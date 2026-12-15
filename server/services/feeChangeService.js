// server/services/feeChangeService.js
//
// Admin fee changes: schedule a new fee from a chosen month, or cancel a
// scheduled change that has not started yet. Each runs in ONE transaction
// with its required audit (all or nothing).
//
// Rules (Dhaka calendar, fee always starts on the 1st of the month):
//   - Effective month: the current month (only while it has no charges yet)
//     or any later month up to MAX_FEE_SCHEDULE_MONTHS ahead.
//     Past months are never changed: their charges are already priced.
//   - Cancel: only a change whose month is still in the FUTURE. Once its
//     month starts, the billing run may price charges with it at any time,
//     so it is history and can no longer be removed.
//
// Example (now = 2026-12):
//   schedule 400 from 2028-01  → OK
//   schedule 400 from 2026-11  → refused (past)
//   cancel the 2028-01 change  → OK until 31 Dec 2027

import mongoose from "mongoose";
import FeeHistory from "../models/FeeHistory.js";
import MonthlyCharge from "../models/MonthlyCharge.js";
import { createFeeRecord, getFeeForMonth } from "./feeService.js";
import { writeAuditLog } from "./auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { httpError } from "../utils/httpError.js";
import { getDhakaDateParts, toMonthKey } from "../utils/dateTime.js";
import { MAX_FEE_SCHEDULE_MONTHS } from "../configs/paymentConfig.js";

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const shift = ({ year, month }, n) => {
  const index = year * 12 + (month - 1) + n;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
};

const monthOf = (date) => ({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });

// Current month and the scheduling window, as "YYYY-MM" keys.
export const getFeeScheduleWindow = () => {
  const { year, month } = getDhakaDateParts();
  const current = { year, month };
  return {
    current,
    currentKey: toMonthKey(current),
    latestKey: toMonthKey(shift(current, MAX_FEE_SCHEDULE_MONTHS)),
  };
};

// Returns { year, month, key } or { error }.
export const parseEffectiveMonth = (raw, window = getFeeScheduleWindow()) => {
  const match = MONTH_RE.exec(String(raw ?? "").trim());
  if (!match) return { error: "Choose the month the new fee starts (YYYY-MM)." };

  const year = Number(match[1]);
  const month = Number(match[2]);
  const key = toMonthKey({ year, month });

  if (key < window.currentKey) {
    return { error: "A past month cannot get a new fee: its charges are already priced." };
  }
  if (key > window.latestKey) {
    return { error: `A fee change can be scheduled up to ${window.latestKey} (5 years ahead).` };
  }
  return { year, month, key };
};

// ─── schedule ────────────────────────────────────────────────────────────────
// Returns { record, previousFee }. previousFee is the fee in force the month
// BEFORE the change (null for the very first fee), so the member notice is
// right even when other changes are scheduled in between.

export const scheduleFeeChange = async ({ amount, reason, effectiveMonth, createdBy }) =>
  runInTransactionWithRetry(async (session) => {
    const { currentKey } = getFeeScheduleWindow();

    // The current month can only change before it is billed (FIX F35):
    // otherwise one month would have two prices.
    if (effectiveMonth.key === currentKey) {
      const billed = await MonthlyCharge.exists({
        month: effectiveMonth.month,
        year: effectiveMonth.year,
      }).session(session);
      if (billed) {
        throw httpError(
          409,
          "This month's charges are already created, so its fee can no longer change. " +
            "Choose next month or later.",
        );
      }
    }

    let previousFee = null;
    const before = shift(effectiveMonth, -1);
    try {
      previousFee = await getFeeForMonth(before.month, before.year, session);
    } catch {
      previousFee = null; // first fee ever
    }

    if (previousFee === amount) {
      throw httpError(
        400,
        `The fee is already ৳${amount} before ${effectiveMonth.key}. Nothing would change.`,
      );
    }

    const record = await createFeeRecord({
      amount,
      reason,
      createdBy,
      effectiveMonth,
      session,
    }).catch((error) => {
      // Duplicate effective date (checked, or caught by the unique index).
      // Anything else is rethrown untouched, so transient transaction
      // errors keep their labels and are retried.
      if (error?.code === 11000 || /already recorded/.test(error?.message ?? "")) {
        throw httpError(
          409,
          error.code === 11000
            ? "A fee change is already recorded for this month."
            : error.message,
        );
      }
      throw error;
    });

    await writeAuditLog({
      action: "FEE_CHANGED",
      performedBy: createdBy,
      targetId: record._id,
      description:
        `Monthly fee ${previousFee === null ? "set" : `changed from ৳${previousFee}`} ` +
        `to ৳${record.amount}, effective ${effectiveMonth.key}.`,
      before: previousFee === null ? undefined : { amount: previousFee },
      after: { amount: record.amount, effectiveFrom: record.effectiveFrom },
      metadata: { reason: reason || null },
      session,
      required: true,
    });

    return { record, previousFee };
  });

// ─── cancel ──────────────────────────────────────────────────────────────────
// Returns { record, previousFee, feeAfter } (record = the deleted change).
// The audit keeps the full record, so nothing is lost from the history.

export const cancelScheduledFeeChange = async ({ id, reason, cancelledBy }) => {
  if (!mongoose.isValidObjectId(id)) throw httpError(400, "Invalid fee record");

  return runInTransactionWithRetry(async (session) => {
    const record = await FeeHistory.findById(id).session(session).lean();
    if (!record) throw httpError(404, "Fee change not found");

    const { currentKey } = getFeeScheduleWindow();
    const recordMonth = monthOf(record.effectiveFrom);
    const recordKey = toMonthKey(recordMonth);

    if (recordKey <= currentKey) {
      throw httpError(
        409,
        "This fee has already started, so it is part of the history and cannot be cancelled. " +
          "To change it, schedule a new fee from a coming month.",
      );
    }

    const before = shift(recordMonth, -1);
    let previousFee = null;
    try {
      previousFee = await getFeeForMonth(before.month, before.year, session);
    } catch {
      previousFee = null;
    }

    const { deletedCount } = await FeeHistory.deleteOne({ _id: record._id }, { session });
    if (deletedCount !== 1) throw httpError(409, "This fee change was just changed. Reload and try again.");

    // Fee that now applies in that month (the previous fee, or an earlier
    // scheduled one). Read after the delete, in the same transaction.
    const feeAfter = await getFeeForMonth(recordMonth.month, recordMonth.year, session);

    const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
    await writeAuditLog({
      action: "FEE_CHANGE_CANCELLED",
      performedBy: cancelledBy,
      targetId: record._id,
      description:
        `Scheduled fee change to ৳${record.amount} from ${recordKey} cancelled. ` +
        `The fee from that month is ৳${feeAfter}.`,
      before: {
        amount: record.amount,
        effectiveFrom: record.effectiveFrom,
        createdBy: record.createdBy,
        reason: record.reason || null,
      },
      after: { feeFromThatMonth: feeAfter },
      metadata: { reason: cleanReason || null },
      session,
      required: true,
    });

    return { record, previousFee, feeAfter };
  });
};

// ─── history with status ─────────────────────────────────────────────────────
// Newest first. status: "scheduled" (starts later), "current" (in force now),
// "past". Only scheduled rows can be cancelled. One query.

export const getFeeHistoryWithStatus = async () => {
  const { currentKey } = getFeeScheduleWindow();
  const history = await FeeHistory.find().sort({ effectiveFrom: -1 }).lean();

  let currentFound = false;
  return history.map((record) => {
    const key = toMonthKey(monthOf(record.effectiveFrom));
    let status = "past";
    if (key > currentKey) status = "scheduled";
    else if (!currentFound) {
      status = "current";
      currentFound = true;
    }
    return { ...record, effectiveMonth: key, status, cancellable: status === "scheduled" };
  });
};
