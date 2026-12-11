// server/controllers/settingsController.js
//
// HTTP layer only — reads req, calls feeService, sends res.
//
// CHANGE (this pass):
//   - A fee change is now a transaction: FeeHistory record + required
//     FEE_CHANGED audit commit together (it was never audited).
//   - Members get one broadcast notification after commit (idempotent).
//   - Setting the very first fee no longer fails: getCurrentFee() throws when
//     no fee exists yet.
//   - Amount is validated as a finite number with a sanity ceiling.

import {
  getCurrentFee,
  getFeeHistory,
  createFeeRecord,
  getFeeForMonth,
} from "../services/feeService.js";
import { writeAuditLog } from "../services/auditService.js";
import { notifyFeeChanged } from "../services/paymentNotificationService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { httpError } from "../utils/httpError.js";
import { isWholeTaka } from "../utils/money.js";
import { getDhakaDateParts } from "../utils/dateTime.js";
import MonthlyCharge from "../models/MonthlyCharge.js";

const MAX_MONTHLY_FEE = 10_000; // typo guard, not a business rule

// ─── GET /api/settings/monthly-fee ───────────────────────────────────────────

export const getMonthlyFee = async (req, res) => {
  try {
    const fee = await getCurrentFee();
    // fee = 500 
    return res.status(200).json({ success: true, monthlyFee: fee });
  } catch (error) {
    console.error("getMonthlyFee error:", error.message);
    return res.status(503).json({
      success: false,
      message: "Fee not yet configured. Please contact the administrator.",
    });
  }
};

// {
//   "success": true,
//   "monthlyFee": 500
// }

// ─── GET /api/settings/fee-history ───────────────────────────────────────────

export const getFeeHistoryHandler = async (req, res) => {
  try {
    const history = await getFeeHistory();
    return res.status(200).json({ success: true, history });
  } catch (error) {
    console.error("getFeeHistory error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "history": [
//     { "amount": 600, "effectiveFrom": "2027-01-01", ... },
//     { "amount": 500, "effectiveFrom": "2026-07-01", ... },
//     { "amount": 300, "effectiveFrom": "2020-01-01", ... }
//   ]
// }






// ─── PUT /api/settings/monthly-fee ───────────────────────────────────────────
// Body: amount (required), reason (optional), effectFrom ("next" | "current")

export const updateMonthlyFee = async (req, res) => {
  try {
    const { amount, reason, effectFrom } = req.body;
    const newAmount = Number(amount);
    // effectFrom 'next' or 'current'
    // newAmount = 600

//     {
//   "amount": 600,
//   "reason": "Inflation adjustment",
//   "effectFrom": "next"
// }

    if (!isWholeTaka(newAmount) || newAmount < 1 || newAmount > MAX_MONTHLY_FEE) {
      return res.status(400).json({
        success: false,
        message: "Amount must be a whole number of taka (no decimals)",
      });
    }

    if (effectFrom && !["next", "current"].includes(effectFrom)) {
      return res.status(400).json({
        success: false,
        message: "effectFrom must be 'next' or 'current'",
      });
    }

    // First-ever fee: nothing to compare against.
    let previousFee = null;
    try {
      previousFee = await getCurrentFee();
    } catch {
      previousFee = null;
    }

    const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 500) : "";

    let record;
    try {
      record = await runInTransactionWithRetry(async (session) => {
        // FIX F35: once this month has been billed, its fee is history.
        // Changing it now would leave the same month at two prices (charges
        // already created keep the old fee, later ones get the new fee).
        if (effectFrom === "current") {
          const { month, year } = getDhakaDateParts();
          const billed = await MonthlyCharge.exists({ month, year }).session(session);
          if (billed) {
            throw httpError(
              409,
              "This month's charges are already created, so its fee can no longer change. " +
                "Set the new fee from next month.",
            );
          }
        }

        const created = await createFeeRecord({
          amount: newAmount,
          reason: cleanReason,
          createdBy: req.clerkUserId,
          effectFromNext: effectFrom !== "current",
          session,
        });

        await writeAuditLog({
          action: "FEE_CHANGED",
          performedBy: req.clerkUserId,
          targetId: created._id,
          description:
            `Monthly fee ${previousFee === null ? "set" : `changed from ৳${previousFee}`} ` +
            `to ৳${created.amount}, effective ${created.effectiveFrom.toISOString().slice(0, 10)}.`,
          before: previousFee === null ? undefined : { amount: previousFee },
          after: { amount: created.amount, effectiveFrom: created.effectiveFrom },
          metadata: { reason: cleanReason || null },
          session,
          required: true,
        });

        return created;
      });
    } catch (createError) {
      if (createError.statusCode === 409) {
        return res.status(409).json({ success: false, message: createError.message });
      }
      const isDuplicateKey       = createError.code === 11000;
      const isAppendOnlyConflict = createError.message?.includes("already recorded");

      if (isDuplicateKey || isAppendOnlyConflict) {
        return res.status(409).json({
          success: false,
          message: isAppendOnlyConflict
            ? createError.message
            : "A fee change is already recorded for this effective date.",
        });
      }
      throw createError;
    }

    // After commit, best-effort. Only when the amount actually changed.
    if (previousFee !== null && previousFee !== record.amount) {
      await notifyFeeChanged({
        recordId: record._id,
        previousFee,
        newFee: record.amount,
        effectiveFrom: record.effectiveFrom,
      });
    }

    return res.status(201).json({
      success:       true,
      monthlyFee:    record.amount,
      effectiveFrom: record.effectiveFrom,
      message: effectFrom === "current"
        ? `Fee updated to ৳${record.amount} — effective this month`
        : `Fee updated to ৳${record.amount} — effective from next month`,
    });
  } catch (error) {
    console.error("updateMonthlyFee error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};


// return res.status(201).json({
//   success: true,
//   monthlyFee: 600,
//   effectiveFrom: "2026-12-01T00:00:00.000Z",
//   message: "Fee updated to ৳600 — effective from next month"
// });



// ─── GET /api/settings/fee-for-month ─────────────────────────────────────────

export const getFeeForMonthHandler = async (req, res) => {
  try {
    const month = parseInt(req.query.month, 10);
    const year  = parseInt(req.query.year,  10);

    if (!month || month < 1 || month > 12) {
      return res.status(400).json({
        success: false,
        message: "month must be between 1 and 12",
      });
    }

    if (!year || year < 2020) {
      return res.status(400).json({
        success: false,
        message: "year must be 2020 or later",
      });
    }

    const fee = await getFeeForMonth(month, year);

    return res.status(200).json({ success: true, month, year, fee });
  } catch (error) {
    console.error("getFeeForMonth error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "month": 10,
//   "year": 2026,
//   "fee": 500
// }