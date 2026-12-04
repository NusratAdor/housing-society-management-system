// server/services/creditService.js
//
// Advance payment / credit balance system.
//
// The credit balance is NEVER stored as a mutable number: it is derived from
// Payment.advanceAmount and PaymentAllocation records.
//
// A monthly charge is cleared by credit all-or-nothing, oldest first. If credit
// does not fully cover the oldest charge, nothing is applied and the office
// controls any fee-change difference (deliberate business rule).
//
// CHANGE (this pass):
//   - applyCreditToMonthlyCharge / reconcileMemberCredit take { notify }.
//     notify:true (cron, default): in-app notification + queued
//     "credit_applied" email.
//     notify:false (admin payment approval): the single payment confirmation
//     message/email already states what credit paid for.
//   - Notification wording lives in paymentNotificationService (idempotent).
//   - The result carries creditAfter so the message states credit remaining.
//   - Public return values are unchanged (boolean / array of charge ids).
//
// creditVersion is a transaction-serialization point, not an optimistic lock.

import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import PaymentAllocation from "../models/PaymentAllocation.js";
import MonthlyCharge from "../models/MonthlyCharge.js";
import Member from "../models/Member.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { writeAuditLog } from "./auditService.js";
import { enqueueEmail } from "./emailQueueService.js";
import {
  notifyCreditApplied,
  notifyCreditShortfall,
} from "./paymentNotificationService.js";

const MONTH_NAMES = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];


// A month fully covered by credit is routine: in-app notification only.
// Set to true to also email it (it counts against the daily email budget).
const EMAIL_ON_CREDIT_APPLIED = false;

// Credit left on one deposit. Shared by the per-member and the bulk reader.
const remainingCredit = (deposit, totalAllocated) => {

//  deposit = {
//   "_id": "pay_101",
//   "member": "m_rafiq",
//   "amount": 1200,
//   "advanceAmount": 800,
//   "status": "completed",
//   "paidAt": "2026-09-05T10:00:00.000Z"
// }


  // totalAllocated: sum of PaymentAllocation.amount sourced from this deposit (Payment._id).
  // PaymentAllocation rows are only created when a charge is paid—not when a payment is made or credit is banked.


// PaymentAllocation collection, first one from direct payment
//  {
//   "_id": "alloc_1",
//   "payment": "pay_101",
//   "member": "m_rafiq",
//   "chargeType": "monthly",
//   "chargeId": "ch_sep",
//   "amount": 400
// }

// this one from credit 
// {
//   "_id": "alloc_2",
//   "payment": "pay_101",
//   "member": "m_rafiq",
//   "chargeType": "monthly",
//   "chargeId": "ch_oct",
//   "amount": 400
// }

// totalAllocated = 400 + 400 = 800
  
  const chargesPortion = deposit.amount - deposit.advanceAmount;      // 1200 - 800 = 400 
  const appliedFromCredit = Math.max(0, totalAllocated - chargesPortion);  // Math.max(0, 800 - 400) = 400
  return deposit.advanceAmount - appliedFromCredit;   // 800 - 400 = 400 (remaining credit from advanceAmount)
};


// ─── getAvailableCreditDeposits ─────────────────────────────────────────────
// Completed payments that still have unapplied credit, oldest first (FIFO).

const getAvailableCreditDeposits = async (memberId, session = null) => {
  const memberObjectId = new mongoose.Types.ObjectId(memberId);

  const depositQuery = Payment.find({
    member: memberObjectId,
    advanceAmount: { $gt: 0 },
    status: "completed",
  })
    .sort({ paidAt: 1 })
    .select("amount advanceAmount paidAt");
  if (session) depositQuery.session(session);
  const deposits = await depositQuery.lean();

  // deposits = [{ _id: "pay_101", amount: 1200, advanceAmount: 800, paidAt: 2026-09-05T10:00:00.000Z }]

  if (deposits.length === 0) return [];

  const depositIds = deposits.map((d) => d._id);
  // ["pay_101"]

  const allocationTotalsAgg = PaymentAllocation.aggregate([
    { $match: { payment: { $in: depositIds } } },
    { $group: { _id: "$payment", total: { $sum: "$amount" } } },
  ]);
  if (session) allocationTotalsAgg.session(session);
  const allocationTotals = await allocationTotalsAgg;

  // e.g., if `pay_101` had two allocations of 400 and 400, `allocationTotals` would be [{ _id: "pay_101", total: 800 }].

  const allocatedByPayment = Object.fromEntries(
    allocationTotals.map((a) => [String(a._id), a.total]),
  );
 //   alloc_1 (ch_sep) = 400, alloc_2 (ch_oct) = 400 -> totalAllocated = 800
//   allocatedByPayment = { pay_101: 800 }

  return deposits
        .map((deposit) => ({
      paymentId: deposit._id,
      remaining: remainingCredit(deposit, allocatedByPayment[String(deposit._id)] || 0),   // remainingCredit(deposit, 800)
    }))     
    .filter((d) => d.remaining > 0);
};

// Step 1 (.map):
//   chargesPortion = 1200 - 800 = 400
//   appliedFromCredit = Math.max(0, 800 - 400) = 400
//   remaining = 800 - 400 = 400
//   -> [{ paymentId: "pay_101", remaining: 400 }]
//
// Step 2 (.filter):
//   400 > 0 is true, so it stays in the returned array.
//
// Final return value:
// [{ paymentId: "pay_101", remaining: 400 }]


// (And if `totalAllocated` were 1200 —> meaning all 800 of the credit was used up—then `remaining` would be 0, and `.filter((d) => d.remaining > 0)` would drop it and return `[]`.)





// ─── getMemberCreditBalance ───────────────────────────────────────────────

export const getMemberCreditBalance = async (memberId, session = null) => {
  const deposits = await getAvailableCreditDeposits(memberId, session);
  return deposits.reduce((sum, d) => sum + d.remaining, 0);
};

// With:
//   deposits = [{ paymentId: "pay_101", remaining: 400 }, { paymentId: "pay_102", remaining: 100 }]
//
// .reduce((sum, d) => sum + d.remaining, 0):
//   start: sum = 0
//   d_1 (400): 0 + 400 = 400
//   d_2 (100): 400 + 100 = 500
//
// Final return value:
//   500 (or 0 if deposits is [])





// ─── applyCreditToMonthlyCharge ───────────────────────────────────────────
// Returns true if the charge was fully cleared by credit, false otherwise.

export const applyCreditToMonthlyCharge = async (
  memberId,
  chargeId,
  { notify = true } = {},
) => {
  const outcome = await runInTransactionWithRetry(async (session) => {
    // Concurrency guard — see file header.
    await Member.updateOne(
      { _id: memberId },
      { $inc: { creditVersion: 1 } },
      { session },
    );

    const charge = await MonthlyCharge.findById(chargeId).session(session);

    // charge = { _id: "ch_dec", member: "m_rafiq", month: 12, year: 2026, amount: 500, status: "Unpaid" }

    // Edge case: missing charge or already "Paid" -> do nothing, return { applied: false }.
    if (!charge || charge.status !== "Unpaid") {
      return { applied: false };
    }

    const deposits = await getAvailableCreditDeposits(memberId, session); 
     //   deposits = [{ paymentId: "pay_101", remaining: 400 }] 

    const totalAvailable = deposits.reduce((sum, d) => sum + d.remaining, 0);

    // totalAvailable = 400
    // All-or-nothing guard: if credit < charge.amount, nothing is allocated or deducted.
    

    if (totalAvailable < charge.amount) {
      return {
        applied: false,
        shortfall: totalAvailable > 0,
        available: totalAvailable,
        chargeAmount: charge.amount,
        month: charge.month,
        year: charge.year,
      };
    }

    //   400 < 500 is true -> returns { applied: false, shortfall: true, available: 400, chargeAmount: 500, month: 12, year: 2026 }

    //   No PaymentAllocation created, ch_dec stays "Unpaid", 400 credit stays untouched, shortfall notice/email queued.


    // Example B (Cleared after member pays remaining 100 -> totalAvailable = 500 across pay_101 (400) & pay_102 (100)):

    let remainingToCover = charge.amount;  // 500
    const allocationDocs = [];
    const sourcePaymentIds = [];
    const now = new Date();

    for (const deposit of deposits) {
      if (remainingToCover <= 0) break;

      const amountFromThisDeposit = Math.min(deposit.remaining, remainingToCover);

      // pay_101: min(400, 500) = 400 
      // pay_102: min(100, 100) = 100

      if (amountFromThisDeposit > 0) {
        sourcePaymentIds.push(String(deposit.paymentId));
      }
      // sourcePaymentIds pushes "pay_101"
      // sourcePaymentIds pushes "pay_102"

      allocationDocs.push({
        payment: deposit.paymentId,
        member: charge.member,
        chargeType: "monthly",
        chargeId: charge._id,
        amount: amountFromThisDeposit,
        allocatedAt: now,
      });


  // [
  //   {
  //     _id: ObjectId("674a1...01"),
  //     payment: ObjectId("pay_101"),
  //     member: ObjectId("m_rafiq"),
  //     chargeType: "monthly",
  //     chargeId: ObjectId("ch_dec"),
  //     amount: 400,
  //     allocatedAt: ISODate("2026-11-30T15:00:00.000Z")
  //   },


  //   {
  //     _id: ObjectId("674a1...02"),
  //     payment: ObjectId("pay_102"),
  //     member: ObjectId("m_rafiq"),
  //     chargeType: "monthly",
  //     chargeId: ObjectId("ch_dec"),
  //     amount: 100,
  //     allocatedAt: ISODate("2026-11-30T15:00:00.000Z")
  //   }
  // ]


      remainingToCover -= amountFromThisDeposit;
      // remainingToCover = 100
      // remainingToCover = 0 -> break
    }


    // Persist allocations, mark monthly charge "Paid", and write required audit log in the same transaction.
    await PaymentAllocation.insertMany(allocationDocs, { session, ordered: true });

    charge.status = "Paid";
    charge.paidAt = now;
    await charge.save({ session });

    await writeAuditLog({
      action: "PAYMENT_CREDIT_APPLIED",
      performedBy: "SYSTEM",
      targetId: charge._id,
      description:
        `Advance credit of ৳${charge.amount.toLocaleString()} ` +
        `applied to ${charge.month}/${charge.year} monthly charge.`,
      after: { chargeStatus: "Paid", amount: charge.amount },
      metadata: {
        memberId: String(memberId),
        month: charge.month,
        year: charge.year,
        amount: charge.amount,
        sourcePaymentIds,
      },
      session,
      required: true,
    });

    return {
      applied: true,
      month: charge.month,
      year: charge.year,
      amount: charge.amount,
      creditAfter: totalAvailable - charge.amount,
    };
  });

  //   returns outcome = { applied: true, month: 12, year: 2026, amount: 500, creditAfter: 0 } -> outer returns true.
  // if totalAvailable 700 and charge.amount 500, then creditAfter = 200


 // Runs strictly AFTER commit so rolled-back txns never notify and notification/email errors never fail payments.
  // notify:false is passed during admin payment approval because the approval statement already covers it.

  if (notify && (outcome.applied || outcome.shortfall)) {
    try {
      const member = await Member.findById(memberId)
        .select("clerkUserId name email")
        .lean();

        // { clerkUserId: "user_rafiq", name: "Rafiq", email: "rafiq@mail.com" }

      if (member) {
        if (outcome.applied) {
          if (member.clerkUserId) {
            await notifyCreditApplied({
              clerkUserId: member.clerkUserId,
              chargeId,
              month: outcome.month,
              year: outcome.year,
              amount: outcome.amount,
              creditAfter: outcome.creditAfter,
            });
          }

          if (EMAIL_ON_CREDIT_APPLIED && member.email) {
            try {
              await enqueueEmail({
                to: member.email,
                subject: `${MONTH_NAMES[outcome.month]} ${outcome.year} fee paid from your credit`,
                type: "credit_applied",
                dedupeKey: `CREDIT_APPLIED:${chargeId}`,
                payload: {
                  name: member.name,
                  month: outcome.month,
                  year: outcome.year,
                  amount: outcome.amount,
                  creditAfter: outcome.creditAfter,
                },
              });
            } catch (queueError) {
              console.error(
                `[CreditService] credit_applied email not queued:`,
                queueError.message,
              );
            }
          }
        } else {
          if (member.clerkUserId) {
            await notifyCreditShortfall({
              clerkUserId: member.clerkUserId,
              chargeId,
              month: outcome.month,
              year: outcome.year,
              chargeAmount: outcome.chargeAmount,
              available: outcome.available,
            });
          }

          // The email has its OWN key: a failed enqueue is retried by the next
          // reconcile run (the daily sweep); a queued one is never repeated.

          // remaining = 500 - 400 = 100; dedupeKey `CREDIT_SHORT:${chargeId}` prevents duplicate queueing.
          if (member.email) {
            const remaining = outcome.chargeAmount - outcome.available;
            try {
              await enqueueEmail({
                to: member.email,
                subject: `Action required: ৳${remaining.toLocaleString()} remaining for ${MONTH_NAMES[outcome.month]} ${outcome.year}`,
                type: "credit_shortfall",
                dedupeKey: `CREDIT_SHORT:${chargeId}`,
                payload: {
                  name: member.name,
                  month: outcome.month,
                  year: outcome.year,
                  feeAmount: outcome.chargeAmount,
                  creditBalance: outcome.available,
                  amount: remaining,
                },
              });

              // payload: { name: "Rafiq", month: 12, year: 2026, feeAmount: 500, creditBalance: 400, amount: 100 }
              
            } catch (queueError) {
              console.error(
                `[CreditService] credit_shortfall email not queued:`,
                queueError.message,
              );
            }
          }
        }
      }
    } catch (notifyError) {
      console.error(
        `[CreditService] Notification step failed for member ${memberId}:`,
        notifyError.message,
      );
    }
  }

  return outcome.applied;
};

// ─── reconcileMemberCredit ───────────────────────────────────────────────
// Re-attempts credit application for outstanding monthly charges, oldest
// first, stopping at the first one credit cannot fully cover.
// Returns the _ids of the charges newly cleared.

export const reconcileMemberCredit = async (memberId, { notify = true } = {}) => {
  const outstandingCharges = await MonthlyCharge.find({
    member: memberId,
    status: "Unpaid",
  })
    .sort({ year: 1, month: 1 })
    .select("_id")
    .lean();

// outstandingCharges = [{ _id: "ch_dec" }, { _id: "ch_jan" }]


  const cleared = [];

  for (const charge of outstandingCharges) {
    const applied = await applyCreditToMonthlyCharge(memberId, charge._id, { notify });
    if (!applied) break;
    cleared.push(charge._id);
  }

  return cleared;
};

// Credit balance of EVERY member in two queries (reports). Same formula as above.
export const getCreditBalanceMap = async () => {
  const deposits = await Payment.find({ advanceAmount: { $gt: 0 }, status: "completed" })
    .select("member amount advanceAmount")
    .lean();
  if (deposits.length === 0) return new Map();

  // With:
//   pay_101 (member: "m_rafiq", amount: 1200, advanceAmount: 800), totalAllocated = 800 -> remaining = 400
//   -> balances Map has key "m_rafiq" => 400 (returns empty Map if no completed advance deposits exist).

  const totals = await PaymentAllocation.aggregate([
    { $match: { payment: { $in: deposits.map((d) => d._id) } } },
    { $group: { _id: "$payment", total: { $sum: "$amount" } } },
  ]);
  const allocated = new Map(totals.map((t) => [String(t._id), t.total]));

  const balances = new Map();
  for (const deposit of deposits) {
    const remaining = remainingCredit(deposit, allocated.get(String(deposit._id)) || 0);
    if (remaining > 0) {
      const key = String(deposit.member);
      balances.set(key, (balances.get(key) || 0) + remaining);
    }
  }
  return balances;
};