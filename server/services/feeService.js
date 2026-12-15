// server/services/feeService.js
//
// Fee lookups and prepay planning. No req/res knowledge.
//
// CHANGE (this pass):
//   - getPrepayPlan(): prices EACH future month from FeeHistory (the dropdown
//     used today's fee for every month), walks existing credit month by month,
//     and returns the capacity used by the backend validation.
//   - createFeeRecord() can run inside the caller's transaction (session).
//   - getCurrentFee() uses the Dhaka business month; getFeesForMonths() does
//     one query for many months.

import FeeHistory from "../models/FeeHistory.js";
import { getDhakaDateParts } from "../utils/dateTime.js";
import { MAX_PREPAY_MONTHS } from "../configs/paymentConfig.js";
import { httpError } from "../utils/httpError.js";

const noFeeError = (month, year) =>
  httpError(
    500,
    `No fee configured for ${month}/${year}. Run scripts/seedInitialFee.js or set a fee covering this month before generating charges.`,
  );


 
// ─── getFeeForMonth ───────────────────────────────────────────────────────────

export const getFeeForMonth = async (month, year, session = null) => {
  const firstDayOfMonth = new Date(Date.UTC(year, month - 1, 1));

  const query = FeeHistory.findOne({
    effectiveFrom: { $lte: firstDayOfMonth },
  }).sort({ effectiveFrom: -1 });

  if (session) query.session(session);

  const record = await query.lean();
  if (!record) throw noFeeError(month, year);

  return record.amount;
};

// ─── getFeesForMonths ─────────────────────────────────────────────────────────
// ONE query for many months; matched in memory. Returns [{ month, year, amount }].

export const getFeesForMonths = async (periods, session = null) => {
  if (periods.length === 0) return [];

  //   Periods = [
//   { month: 10, year: 2026 },
//   { month: 11, year: 2026 }
// ]

  const query = FeeHistory.find({})
    .sort({ effectiveFrom: 1 })
    .select("amount effectiveFrom");

  if (session) query.session(session);

  const records = await query.lean();
//   records = [
//   { amount: 400, effectiveFrom: 2026-01-01 },
//   { amount: 500, effectiveFrom: 2026-07-01 },
//   { amount: 600, effectiveFrom: 2027-01-01 }
// ]

  return periods.map(({ month, year }) => {
    const monthStart = Date.UTC(year, month - 1, 1);      // 1 October 2026

    let match = null; // { amount: 500, effectiveFrom: 2026-07-01 }
    for (const record of records) {
      if (record.effectiveFrom.getTime() <= monthStart) match = record;
      else break;
    }

    if (!match) throw noFeeError(month, year);
    return { month, year, amount: match.amount };
  });

  // { month: 10, year: 2026, amount: 500 },
  // { month: 11, year: 2026, amount: 500 }
};

// ─── getCurrentFee ────────────────────────────────────────────────────────────
// Fee of the current Dhaka business month.

// Earliest seat paidThroughMonth the system can bill from ("YYYY-MM"), or null
// when no fee exists yet. The first billed month is paidThrough + 1 and must
// have a fee in FeeHistory, so paidThrough may be at most one month before
// the first fee. Checked when seats are created/edited/imported, so a bad
// value fails there with a clear message instead of blocking the member's
// registration later.
export const getEarliestPaidThroughMonth = async (session = null) => {
  const query = FeeHistory.findOne().sort({ effectiveFrom: 1 }).select("effectiveFrom");
  if (session) query.session(session);
  const first = await query.lean();
  if (!first) return null;

  const d = new Date(first.effectiveFrom);
  const before = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return `${before.getUTCFullYear()}-${String(before.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const getCurrentFee = async () => {
  const { month, year } = getDhakaDateParts();
  return getFeeForMonth(month, year);
};
// amount: 500


// ─── getFeeHistory ────────────────────────────────────────────────────────────

export const getFeeHistory = async () => {
  return FeeHistory.find().sort({ effectiveFrom: -1 }).lean();
};

// [
//   { amount: 600, effectiveFrom: 2027-01-01, ... },
//   { amount: 500, effectiveFrom: 2026-07-01, ... },
//   { amount: 400, effectiveFrom: 2026-01-01, ... },
//   { amount: 300, effectiveFrom: 2020-01-01, ... }  // genesis
// ]

// ─── getPrepayPlan ────────────────────────────────────────────────────────────
// What a member can prepay, priced at each month's real FeeHistory fee.
//
//   newestCharge  { month, year } of the member's newest MonthlyCharge, or null
//   creditBalance current available credit
//
// Example: credit ৳300; Oct fee ৳400, Nov ৳400:
//   Oct not covered (300 < 400); leftover 300
//   option "through Oct" costs 400 − 300 = ৳100
//   option "through Nov" costs 800 − 300 = ৳500
//
// Window: from the first unbilled month up to `limit` = current Dhaka month +
// MAX_PREPAY_MONTHS (rolling 5 years). Credit + advance can never go past it.
//
// Returns { fees, capacity, options: [{ month, year, fee, cost }],
//           coveredThrough, limit: { month, year } }

const monthIndex = ({ month, year }) => year * 12 + (month - 1);


const shiftMonth = ({ month, year }, n) => {
  const idx = monthIndex({ month, year }) + n;
  return { month: (idx % 12) + 1, year: Math.floor(idx / 12) };
};

// shiftMonth({11,2026}, 1) -> { month: 12, year: 2026 }
// shiftMonth({12,2026}, 1) -> { month: 1, year: 2027 }
// shiftMonth({9,2026}, 3) ->{ month: 12, year: 2026 }

export const getPrepayPlan = async ({
  newestCharge = null,
  creditBalance = 0,
  paidThrough = null, // seat paidThroughMonth { month, year } (FIX F34)
}) => {
  const { year, month } = getDhakaDateParts();
  const current = { month, year };  // { month: 11, year: 2026 }



  // First month not billed yet: the month after the newest charge, never
  // earlier than the current Dhaka month.
  // The seat's paidThroughMonth counts as "billed and paid" too: a member who
  // joined paid through the current month has no charge for it, and must not
  // be offered that month again (FIX F34).
  const latestKnown = [newestCharge, paidThrough]
    .filter(Boolean)
    .reduce((a, b) => (a && monthIndex(a) >= monthIndex(b) ? a : b), null);
  const afterNewest = latestKnown ? shiftMonth(latestKnown, 1) : current;
  
  //newestCharge = { month: 9, year: 2026 }
  // → shiftMonth(..., 1) → October -2026
  // afterNewest = { month: 10, year: 2026 }

  const firstUnbilled =
    monthIndex(afterNewest) >= monthIndex(current) ? afterNewest : current;

// monthIndex(afterNewest) = 24321 (October)
// monthIndex(current) = 24322 (November)
// 24321 < 24322 → So, firstUnbilled = current

// firstUnbilled = { month: 11, year: 2026 }

  // Rolling limit, the same for every member: current month + 60.
  const limit = shiftMonth(current, MAX_PREPAY_MONTHS);
  const count = Math.max(0, monthIndex(limit) - monthIndex(firstUnbilled) + 1);
  const periods = Array.from({ length: count }, (_, i) => shiftMonth(firstUnbilled, i));

//   periods = [
//   { month: 11, year: 2026 }, // i=0
//   { month: 12, year: 2026 }, // i=1
//   { month: 1,  year: 2027 }, // i=2
//   { month: 2,  year: 2027 }, // i=3
//   { month: 3,  year: 2027 }, // i=4
//   { month: 4,  year: 2027 }, // i=5
// ]

  const fees = await getFeesForMonths(periods);

//   fees = [
//   { month: 11, year: 2026, amount: 500 },
//   { month: 12, year: 2026, amount: 500 },
//   { month: 1,  year: 2027, amount: 500 },
//   { month: 2,  year: 2027, amount: 500 },
//   { month: 3,  year: 2027, amount: 500 },
//   { month: 4,  year: 2027, amount: 500 },
// ]

  const capacity = fees.reduce((sum, f) => sum + f.amount, 0);     // capacity = 3000

  // Existing credit covers whole months, oldest first (all-or-nothing).
  let remaining = creditBalance;
  let covered = 0;
  while (covered < fees.length && remaining >= fees[covered].amount) {
    remaining -= fees[covered].amount;
    covered += 1;
  }
  // remaining = 300
  // covered = 0



  let running = -remaining;
  const options = fees.slice(covered).map((f) => {
    running += f.amount;
    return { month: f.month, year: f.year, fee: f.amount, cost: running };
  });

//   options = [
//   { month: 11, year: 2026, fee: 500, cost: 200 },
//   { month: 12, year: 2026, fee: 500, cost: 700 },
//   { month: 1,  year: 2027, fee: 500, cost: 1200 },
//   { month: 2,  year: 2027, fee: 500, cost: 1700 },
//   { month: 3,  year: 2027, fee: 500, cost: 2200 },
//   { month: 4,  year: 2027, fee: 500, cost: 2700 },
// ]




  return {
    fees,
    capacity,
    options,
    coveredThrough:
      covered > 0
        ? { month: fees[covered - 1].month, year: fees[covered - 1].year }
        : null,
    limit,
  };
};

// say, there is credit 300
// {
//   fees: [...],
//   capacity: 3000,
//   options: [
//     { month: 11, year: 2026, fee: 500, cost: 200 },
//     { month: 12, year: 2026, fee: 500, cost: 700 },
//     { month: 1, year: 2027, fee: 500, cost: 1200 },
//     ...
//   ],
//   coveredThrough: null
// }

// ─── createFeeRecord ─────────────────────────────────────────────────────────
// Effective from the 1st of `effectiveMonth` ({ month, year }). The caller
// validates the month range (feeController). A duplicate effective date is
// rejected. Pass `session` to run inside the caller's transaction.

export const createFeeRecord = async ({
  amount,
  reason,
  createdBy,
  effectiveMonth,
  session = null,
}) => {
  const effectiveFrom = new Date(Date.UTC(effectiveMonth.year, effectiveMonth.month - 1, 1));

  const duplicateMessage = (existingAmount) =>
    `A fee change is already recorded effective ${effectiveFrom.toISOString().slice(0, 10)}` +
    (existingAmount !== undefined ? ` (৳${existingAmount})` : "") +
    `. If it is a scheduled change that is wrong, cancel it in Fee History first.`;

  const existingQuery = FeeHistory.findOne({ effectiveFrom });
  if (session) existingQuery.session(session);
  const existing = await existingQuery;
  if (existing) throw new Error(duplicateMessage(existing.amount));

  try {
    const [record] = await FeeHistory.create(
      [{ amount, effectiveFrom, createdBy, reason: reason || "" }],
      session ? { session } : undefined,
    );
    return record;
  } catch (error) {
    if (error?.code === 11000) throw new Error(duplicateMessage());
    throw error;
  }
};