// server/services/openingCreditService.js
//
// Opening credit: advance a member paid at the office before the switch to
// this system. It is stored on the seat (MemberSeat.openingCredit) until the
// member registers, then becomes ONE normal credit deposit:
//
//   Payment { amount = advanceAmount = openingCredit, status: "completed",
//             isOpeningCredit: true, transactionId: "OPENING-<memberId>" }
//
// From then on the existing credit system uses it like any advance: each new
// month's fee is taken from credit at that month's fee, a shortfall sends the
// usual "remaining" notice, and more advance can be added online.
//
// It is NOT cash received through this system, so every cash total and
// collection report filters it out (CASH_PAYMENT in utils/paymentFilters.js),
// and it has no receipt.
//
// Example: openingCredit 9000, fee 300 → credit covers Jan 2027 … Jun 2029
// (30 months) unless the fee changes on the way.

import Payment from "../models/Payment.js";
import { isWholeTaka } from "../utils/money.js";
import { getDhakaDateParts } from "../utils/dateTime.js";
import { getFeeForMonth } from "./feeService.js";

// Same 5-year ceiling as online advance: at most 60 months of the current fee.
export const MAX_OPENING_CREDIT_MONTHS = 60;

// "" / null / undefined → 0. Returns { value } or { error }.
export const parseOpeningCredit = (raw) => {
  if (raw === undefined || raw === null || String(raw).trim() === "") return { value: 0 };
  const text = String(raw).trim().replace(/,/g, ""); // "9,000" from a spreadsheet
  if (!/^\d+$/.test(text)) {
    return { error: "openingCredit must be a whole number of taka (0 or more)" };
  }
  const value = Number(text);
  if (!isWholeTaka(value)) return { error: "openingCredit is too large" };
  return { value };
};

// { limit, fee } for the current Dhaka month, or null when no fee is set yet.
// One query. Callers that check many rows call it once.
export const getOpeningCreditLimit = async (session = null) => {
  const { month, year } = getDhakaDateParts();
  try {
    const fee = await getFeeForMonth(month, year, session);
    return { fee, limit: fee * MAX_OPENING_CREDIT_MONTHS };
  } catch {
    return null; // no fee history yet
  }
};

// Error text or null. `limitInfo` comes from getOpeningCreditLimit().
export const checkOpeningCreditLimit = (amount, limitInfo) => {
  if (!amount) return null;
  if (!limitInfo) {
    return "Set the monthly fee history before entering opening credit.";
  }
  if (amount > limitInfo.limit) {
    return (
      `openingCredit cannot be more than ৳${limitInfo.limit.toLocaleString("en-US")} ` +
      `(5 years at the current fee of ৳${limitInfo.fee.toLocaleString("en-US")})`
    );
  }
  return null;
};

// Creates the credit deposit inside the caller's transaction (registration).
// The unique transactionId makes a second deposit for the same member
// impossible, even if this were ever called twice.
export const createOpeningCreditDeposit = async ({ memberId, amount, session }) => {
  if (!amount) return null;
  const now = new Date();
  // No confirmedAt and no receiptNumber: it was not confirmed as a payment
  // here, so no "payment confirmed" email or receipt is ever produced.
  const [payment] = await Payment.create(
    [
      {
        member: memberId,
        amount,
        advanceAmount: amount,
        transactionId: `OPENING-${memberId}`,
        status: "completed",
        gateway: "manual",
        paidAt: now,
        recordedBy: "SYSTEM",
        recordedByRole: "system",
        isOpeningCredit: true,
      },
    ],
    { session },
  );
  return payment;
};
