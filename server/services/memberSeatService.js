// server/services/memberSeatService.js
//
// Handles historical MonthlyCharge generation when a MemberSeat is claimed.
//
// MemberSeat.paidThroughMonth is a historical provisioning fact:
//   "The member had already settled dues through this month
//    before joining the digital system."
//
// This service converts that fact into real MonthlyCharge records.
//
// Important:
//   - MonthlyCharge.amount is locked from FeeHistory.
//   - FeeHistory is queried for EACH historical month.
//   - All database operations use the caller's transaction session.
//   - This service does NOT start its own transaction because the
//     member-registration flow already owns the transaction.
//
// Example: paidThroughMonth = "2026-03", current month = "2026-10"
//   creates 2026-04 … 2026-10, each with the fee effective that month.
//
// FIX (production): a seat with a missing/invalid paidThroughMonth now gives
// a clear 400 ("contact the office") instead of a 500 "Server error".
// No charges are guessed: registration still stops until the admin fixes
// the seat, so no money is silently skipped.

import mongoose from "mongoose";

import MonthlyCharge from "../models/MonthlyCharge.js";
import MemberSeat from "../models/MemberSeat.js";
import Member from "../models/Member.js";

import { getDhakaDateParts } from "../utils/dateTime.js";
import { getFeesForMonths } from "./feeService.js";
import { httpError } from "../utils/httpError.js";

// ─── Helpers ────────────────────────────────────────────────────────────────

const parsePaidThroughMonth = (value) => {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();

  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(normalized);

  if (!match) {
    return null;
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
};

const addOneMonth = ({ year, month }) => {
  if (month === 12) {
    return {
      year: year + 1,
      month: 1,
    };
  }

  return {
    year,
    month: month + 1,
  };
};

// ─── Seat paid-through lookups ──────────────────────────────────────────────
//
// A claimed seat is locked (memberSeatController refuses edits), so its
// paidThroughMonth is a stable fact: "dues settled outside the system through
// this month". Every place that bills or prices months must respect it, not
// only registration (FIX F34: the daily billing run used to bill a member who
// registered with paidThroughMonth = the current month).

// Membership numbers whose claimed seat is already paid through `monthKey`
// ("YYYY-MM") or later. ONE query; "YYYY-MM" strings compare correctly.
export const getPrepaidMembershipNos = async (monthKey, session = null) => {
  const query = MemberSeat.find({
    isClaimed: true,
    paidThroughMonth: { $gte: monthKey },
  }).select("membershipNo");
  if (session) query.session(session);

  const seats = await query.lean();
  return seats.map((seat) => seat.membershipNo);
};

// The member's seat paidThroughMonth as { month, year }, or null.
export const getSeatPaidThrough = async (memberId) => {
  const member = await Member.findById(memberId).select("membershipNo").lean();
  if (!member) return null;

  const seat = await MemberSeat.findOne({
    membershipNo: member.membershipNo,
    isClaimed: true,
  })
    .select("paidThroughMonth")
    .lean();

  return parsePaidThroughMonth(seat?.paidThroughMonth);
};

// ─── generateBackdatedCharges ───────────────────────────────────────────────
//
// Generates all missing MonthlyCharge records between
// paidThroughMonth + 1 and the current Dhaka month.
//
// `session` is optional so the function can also be used safely in
// non-transactional contexts, although registration should always pass it.

export const generateBackdatedCharges = async ({
  memberId,
  paidThroughMonth,
  session = null,
}) => {
  const parsed = parsePaidThroughMonth(paidThroughMonth);

  if (!parsed) {
    console.error(
      `[Registration] Seat for member ${memberId} has missing/invalid paidThroughMonth: ` +
        `${JSON.stringify(paidThroughMonth)} (expected YYYY-MM).`,
    );
    throw httpError(
      400,
      "Your membership seat setup is incomplete. Please contact the Society office.",
    );
  }

  const { year: currentYear, month: currentMonth } = getDhakaDateParts();

  // Start from the month immediately after the externally-paid month.
  let cursor = addOneMonth(parsed);

  const periods = [];

  while (
    cursor.year < currentYear ||
    (cursor.year === currentYear &&
      cursor.month <= currentMonth)
  ) {
    periods.push({
      month: cursor.month,
      year: cursor.year,
    });

    cursor = addOneMonth(cursor);
  }

  // Nothing to generate when the member is already paid through
  // the current month.
  if (periods.length === 0) {
    return {
      created: 0,
      skipped: 0,
      periods: [],
    };
  }

  const memberObjectId =
    new mongoose.Types.ObjectId(memberId);

  // One query instead of one query per month (no N+1).
  const existingQuery = MonthlyCharge.find({
    member: memberObjectId,
    $or: periods.map(({ month, year }) => ({
      month,
      year,
    })),
  }).select("month year");

  if (session) {
    existingQuery.session(session);
  }

  const existingCharges = await existingQuery.lean();

  const existingKeys = new Set(
    existingCharges.map(
      (charge) => `${charge.year}-${charge.month}`,
    ),
  );

  const missingPeriods = periods.filter(
    ({ month, year }) =>
      !existingKeys.has(`${year}-${month}`),
  );

  if (missingPeriods.length === 0) {
    return {
      created: 0,
      skipped: periods.length,
      periods: [],
    };
  }

  // Historical fee lookup: ONE FeeHistory query for every missing month,
  // matched in memory. (Do not use Promise.all with a transaction session:
  // MongoDB does not support parallel operations inside one transaction.)
  const fees = await getFeesForMonths(missingPeriods, session);

  const documents = fees.map(
    ({ month, year, amount }) => ({
      member: memberObjectId,
      month,
      year,
      amount,
      status: "Unpaid",
    }),
  );

  await MonthlyCharge.insertMany(documents, {
    ordered: true,
    ...(session ? { session } : {}),
  });

  return {
    created: documents.length,
    skipped: periods.length - documents.length,
    periods: documents.map(({ month, year, amount }) => ({
      month,
      year,
      amount,
    })),
  };
};
