// server/services/paymentService.js
//
// Core financial query service. The single source of truth for what a member
// owes and what they have paid.
//
// The fundamental principle: NOTHING is stored. Everything is computed from
// MonthlyCharge, ExtraCharge, and PaymentAllocation records.
//
// A monthly charge is either Unpaid or Paid — no partial state — so due
// calculations here are a straightforward sum of Unpaid charge amounts.

import mongoose          from "mongoose";
import MonthlyCharge     from "../models/MonthlyCharge.js";
import ExtraCharge       from "../models/ExtraCharge.js";
import Payment           from "../models/Payment.js";
import PaymentAllocation from "../models/PaymentAllocation.js";
import { CASH_PAYMENT } from "../utils/paymentFilters.js";
import { getCurrentFee } from "./feeService.js";

// ─── getMemberDueBreakdown ────────────────────────────────────────────────
// Builds a member's live billing breakdown (unpaid monthly/extra charges, totals,
// oldest due month, last completed payment, and recent 12-month charge history)
export const getMemberDueBreakdown = async (memberId) => {
  const memberObjectId = new mongoose.Types.ObjectId(memberId);

  const [
    unpaidMonthlyCharges,
    unpaidExtraCharges,
    last12Months,
    lastPayment,
    currentFee,
  ] = await Promise.all([

    MonthlyCharge
      .find({ member: memberObjectId, status: "Unpaid" })
      .sort({ year: 1, month: 1 })
      .lean(),

    // { _id: "m_aug", month: 8, year: 2026, amount: 500, status: "Unpaid" }
    // { _id: "m_sep", month: 9, year: 2026, amount: 500, status: "Unpaid" }

    ExtraCharge
      .find({ member: memberObjectId, status: "Unpaid" })
      .sort({ createdAt: 1 })
      .lean(),

      // { _id: "e_gate", label: "Gate Repair", purpose: "Security gate maintenance", amount: 200, status: "Unpaid" }

      // last 12 months
    MonthlyCharge
      .find({ member: memberObjectId })
      .sort({ year: -1, month: -1 })
      .limit(12)
      .lean(),


// member's last completed payment -> lastPayment
    Payment
      .findOne({ member: memberObjectId, ...CASH_PAYMENT })
      .sort({ paidAt: -1 })
      .lean(),
      // { _id: "pay_old", amount: 500, status: "completed", paidAt: "2026-07-10T10:00:00.000Z" }

    getCurrentFee(),  // current monthly fee -> 500

  ]);

  const totalMonthlyDue = unpaidMonthlyCharges.reduce((sum, c) => sum + c.amount, 0); // 500 + 500 = 1000
  const totalExtraDue   = unpaidExtraCharges.reduce((sum, c) => sum + c.amount, 0); // 200
  const totalDue         = totalMonthlyDue + totalExtraDue;  // 1000 + 200 = 1200

  const paymentStatus = totalDue === 0 ? "Paid" : "Due";

  // Oldest unpaid monthly charge (first item after sorting year/month ascending), or null if none.
  const nextDueMonth = unpaidMonthlyCharges.length > 0
    ? {
        month:  unpaidMonthlyCharges[0].month,
        year:   unpaidMonthlyCharges[0].year,
        amount: unpaidMonthlyCharges[0].amount,
      }
    : null;


    //  nextDueMonth -> {  month: 8, year: 2026, amount: 500 }

  return {
    currentFee,
    unpaidMonthlyCharges,
    unpaidExtraCharges,
    last12Months,
    totalMonthlyDue,
    totalExtraDue,
    totalDue,
    paymentStatus,
    nextDueMonth,
    lastPayment,
  };
};


// {
//   currentFee: 500,
//   unpaidMonthlyCharges: [
//     { _id: "m_aug", month: 8, year: 2026, amount: 500, status: "Unpaid" },
//     { _id: "m_sep", month: 9, year: 2026, amount: 500, status: "Unpaid" },
//   ],
//   unpaidExtraCharges: [
//     {
//       _id: "e_gate",
//       label: "Gate Repair",
//       purpose: "Security gate maintenance",
//       amount: 200,
//       status: "Unpaid",
//     },
//   ],
//   last12Months: [
//     // up to 12 MonthlyCharge docs sorted by { year: -1, month: -1 }
//   ],
//   totalMonthlyDue: 1000,
//   totalExtraDue: 200,
//   totalDue: 1200,
//   paymentStatus: "Due",
//   nextDueMonth: { month: 8, year: 2026, amount: 500 },
//   lastPayment: {
//     _id: "pay_old",
//     amount: 500,
//     status: "completed",
//     paidAt: "2026-07-10T10:00:00.000Z",
//   },
// }





// Edge case: unpaidMonthlyCharges = [], unpaidExtraCharges = []
// {
//   currentFee: 500,
//   unpaidMonthlyCharges: [],
//   unpaidExtraCharges: [],
//   last12Months: [
//     // up to 12 MonthlyCharge docs sorted by { year: -1, month: -1 }
//   ],
//   totalMonthlyDue: 0,
//   totalExtraDue: 0,
//   totalDue: 0,
//   paymentStatus: "Paid",
//   nextDueMonth: null,
//   lastPayment: {
//     _id: "pay_old",
//     amount: 500,
//     status: "completed",
//     paidAt: "2026-07-10T10:00:00.000Z",
//   },
// }





// ─── getMemberPaymentHistory ──────────────────────────────────────────────
// UNCHANGED.

// ─── What each waiting payment is for (admin lists) ─────────────────────────
// Adds `coverage: { months: [{ month, year, amount }], extras: [{ label, amount }] }`
// to every payment, from its pendingMonthlyIds / pendingExtraIds, so the
// admin sees "Nov 2026 – Dec 2026 · Gate repair" instead of "3 dues".
// Two queries for the whole list (no per-payment lookups).
export const attachCoverage = async (payments) => {
  const monthlyIds = payments.flatMap((p) => p.pendingMonthlyIds ?? []);
  const extraIds = payments.flatMap((p) => p.pendingExtraIds ?? []);

  const [charges, extras] = await Promise.all([
    monthlyIds.length
      ? MonthlyCharge.find({ _id: { $in: monthlyIds } }).select("month year amount").lean()
      : [],
    extraIds.length
      ? ExtraCharge.find({ _id: { $in: extraIds } }).select("label amount").lean()
      : [],
  ]);
  const chargeById = new Map(charges.map((c) => [String(c._id), c]));
  const extraById = new Map(extras.map((x) => [String(x._id), x]));

  return payments.map((p) => ({
    ...p,
    coverage: {
      months: (p.pendingMonthlyIds ?? [])
        .map((id) => chargeById.get(String(id)))
        .filter(Boolean)
        .map(({ month, year, amount }) => ({ month, year, amount }))
        .sort((a, b) => a.year - b.year || a.month - b.month),
      extras: (p.pendingExtraIds ?? [])
        .map((id) => extraById.get(String(id)))
        .filter(Boolean)
        .map(({ label, amount }) => ({ label, amount })),
    },
  }));
};

// Fields a member never needs to see in their own history: the private
// storage key of a proof file, and staff Clerk ids.
export const MEMBER_HIDDEN_PAYMENT_FIELDS =
  "-proofFile.path -recordedBy -confirmedBy -rejectedBy -gatewayValidationId";

export const getMemberPaymentHistory = async (memberId, limit = 50) => {
  const memberObjectId = new mongoose.Types.ObjectId(memberId);

  const payments = await Payment
    .find({
      member: memberObjectId,
      status: { $in: ["completed", "failed", "rejected"] },
    })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select(MEMBER_HIDDEN_PAYMENT_FIELDS)
    .lean();

  return payments;
};

// ─── getPaymentAllocationDetails ──────────────────────────────────────────
// UNCHANGED.

export const getPaymentAllocationDetails = async (paymentId) => {
  const paymentObjectId = new mongoose.Types.ObjectId(paymentId);

  const allocations = await PaymentAllocation
    .find({ payment: paymentObjectId })
    .lean();

    // suppose paymentId = "pay_101" completed a payment of total 1200 where August (m_aug, 500), September (m_sep, 500), and gate charge (e_gate, 200) is paid. and in this payment, there are 3 allocations will be created in PaymentAllocation collection. 

// { _id: "al_1", payment: "pay_101", chargeType: "monthly", chargeId: "m_aug", amount: 500 }
// { _id: "al_2", payment: "pay_101", chargeType: "monthly", chargeId: "m_sep", amount: 500 }
// { _id: "al_3", payment: "pay_101", chargeType: "extra", chargeId: "e_gate", amount: 200 }

  if (allocations.length === 0) return { allocations: [], monthly: [], extra: [] };

  // if there's a payment where only had advanceAmount(credit top-up), then there won't be any allocation. then allocations.length === 0 and return { allocations: [], monthly: [], extra: [] }. 

  const monthlyAllocationIds = allocations
    .filter(a => a.chargeType === "monthly")
    .map(a => a.chargeId);

    // monthlyAllocationIds = ["m_aug", "m_sep"];

  const extraAllocationIds = allocations
    .filter(a => a.chargeType === "extra")
    .map(a => a.chargeId);

    // extraAllocationIds = ["e_gate"]

  const [monthlyCharges, extraCharges] = await Promise.all([
    monthlyAllocationIds.length > 0
      ? MonthlyCharge.find({ _id: { $in: monthlyAllocationIds } }).lean()
      : [],
    extraAllocationIds.length > 0
      ? ExtraCharge.find({ _id: { $in: extraAllocationIds } }).lean()
      : [],
  ]);

//monthlyCharges =  [
//   {
//     _id: "65f1a0000000000000000001",
//     member: "65f0000000000000002345ab",
//     month: 8,
//     year: 2026,
//     amount: 500,
//     status: "Paid",
//     paidAt: "2026-11-29T08:15:00.000Z",
//     createdAt: "2026-08-01T00:00:00.000Z",
//     updatedAt: "2026-11-29T08:15:00.000Z",
//     __v: 0
//   },
//   {
//     _id: "65f1a0000000000000000002",
//     member: "65f0000000000000002345ab",
//     month: 9,
//     year: 2026,
//     amount: 500,
//     status: "Paid",
//     paidAt: "2026-11-29T08:15:00.000Z",
//     createdAt: "2026-09-01T00:00:00.000Z",
//     updatedAt: "2026-11-29T08:15:00.000Z",
//     __v: 0
//   }
// ]


// extraCharges [
//   {
//     _id: "65f2c0000000000000000001",
//     member: "65f0000000000000002345ab",
//     label: "Gate Repair",
//     purpose: "Main gate motor and remote repair",
//     amount: 200,
//     status: "Paid",
//     paidAt: "2026-11-29T08:15:00.000Z",
//     createdAt: "2026-10-12T10:30:00.000Z",
//     updatedAt: "2026-11-29T08:15:00.000Z",
//     __v: 0
//   }
// ]


  const monthlyMap = Object.fromEntries(monthlyCharges.map(c => [String(c._id), c]));

//   monthlyMap = {
//   "65f1a0000000000000000001": { _id: "65f1a0000000000000000001", month: 8, year: 2026, amount: 500, status: "Paid" },
//   "65f1a0000000000000000002": { _id: "65f1a0000000000000000002", month: 9, year: 2026, amount: 500, status: "Paid" }
// }

  const extraMap   = Object.fromEntries(extraCharges.map(c => [String(c._id), c]));

//   extraMap = {
//   "65f2c0000000000000000001": {
//     _id: "65f2c0000000000000000001",
//     label: "Gate Repair",
//     purpose: "Main gate motor and remote repair",
//     amount: 200,
//     status: "Paid"
//   }
// }

  const enriched = allocations.map(allocation => {
    if (allocation.chargeType === "monthly") {
      const charge = monthlyMap[String(allocation.chargeId)];
      return {
        ...allocation,
        chargeDetails: charge
          ? { month: charge.month, year: charge.year, amount: charge.amount }    // chargeDetails: { month: 8, year: 2026, amount: 500 }
          : null,
      };
    } else {
      const charge = extraMap[String(allocation.chargeId)];
      return {
        ...allocation,
        chargeDetails: charge
          ? { label: charge.label, purpose: charge.purpose, amount: charge.amount }  // chargeDetails: { label: "Gate Repair", purpose: "Main gate motor and remote repair", amount: 200 }
          : null,
      };
    }
  });


//   enriched = [
//   {
//     _id: "al_1",
//     payment: "pay_101",
//     chargeType: "monthly",
//     chargeId: "65f1a0000000000000000001",
//     amount: 500,
//     chargeDetails: { month: 8, year: 2026, amount: 500 }
//   },
//   {
//     _id: "al_2",
//     payment: "pay_101",
//     chargeType: "monthly",
//     chargeId: "65f1a0000000000000000002",
//     amount: 500,
//     chargeDetails: { month: 9, year: 2026, amount: 500 }
//   },
//   {
//     _id: "al_3",
//     payment: "pay_101",
//     chargeType: "extra",
//     chargeId: "65f2c0000000000000000001",
//     amount: 200,
//     chargeDetails: {
//       label: "Gate Repair",
//       purpose: "Main gate motor and remote repair",
//       amount: 200
//     }
//   }
// ]

  return {
    allocations: enriched,
    monthly: enriched.filter(a => a.chargeType === "monthly"),
    extra:   enriched.filter(a => a.chargeType === "extra"),
  };
};

// ─── getMemberDueSummary ──────────────────────────────────────────────────
// Lightweight version — only totalDue and paymentStatus.


// Example: 
// MonthlyCharge collection:

// { member: "65f0...45ab", month: 7, year: 2026, amount: 500, status: "Paid" }
// { member: "65f0...45ab", month: 8, year: 2026, amount: 500, status: "Unpaid" }
// { member: "65f0...45ab", month: 9, year: 2026, amount: 500, status: "Unpaid" }

// ExtraCharge collection:
// { member: "65f0...45ab", label: "Gate Repair", amount: 200, status: "Unpaid" }

export const getMemberDueSummary = async (memberId) => {
  const memberObjectId = new mongoose.Types.ObjectId(memberId);

  const [monthlyAgg, extraAgg] = await Promise.all([
    MonthlyCharge.aggregate([
      { $match: { member: memberObjectId, status: "Unpaid" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),

    // monthlyAgg = [{ _id: null, total: 1000 }] (500 + 500)

    ExtraCharge.aggregate([
      { $match: { member: memberObjectId, status: "Unpaid" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),

    // extraAgg = [{ _id: null, total: 200 }]

  ]);

  const totalMonthlyDue = monthlyAgg[0]?.total || 0;  // 1000
  const totalExtraDue   = extraAgg[0]?.total   || 0;  // 200
  const totalDue        = totalMonthlyDue + totalExtraDue;  // 1200

  return {
    totalDue,
    totalMonthlyDue,
    totalExtraDue,
    paymentStatus: totalDue === 0 ? "Paid" : "Due",
  };
};

// {
//   totalDue: 1200,
//   totalMonthlyDue: 1000,
//   totalExtraDue: 200,
//   paymentStatus: "Due"
// }