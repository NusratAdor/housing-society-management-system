// server/services/paymentStatementService.js
//
// ONE statement per confirmed payment, rendered by both the in-app
// notification and the confirmation email.
//
//   amount (cash received) = sum(applied) + addedToCredit
//   creditUsed             = months later cleared from credit (not new cash)
//
// `kind` is derived from what actually happened, never from advanceAmount alone:
//   standard   – the payment cleared charges
//   completion – ALL the money went to credit AND a month was cleared with it
//   advance    – ALL the money went to credit and no month was cleared
//
// creditBefore is captured by the caller BEFORE allocation (explicit, not
// reconstructed). paidAt is the real timestamp recorded on the Payment.

import MonthlyCharge from "../models/MonthlyCharge.js";
import ExtraCharge from "../models/ExtraCharge.js";
import { getMemberCreditBalance } from "./creditService.js";
import { getMemberDueSummary } from "./paymentService.js";

const MONTH_NAMES = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export const buildPaymentStatement = async ({
  payment,
  receiptNumber,
  paidAt,
  creditBefore = null,
  allocations = [],
  creditClearedIds = [],
}) => {

//   payment:
// {
//   _id: "pay_77812",
//   member: "mem_4b_01",
//   amount: 4500,
//   advanceAmount: 1500,
//   paidAt: new Date("2026-12-01T01:05:00.000Z")
// }
// receiptNumber = "RCP-2026-0091"

// paidAt = new Date("2026-12-01T01:05:00.000Z")

// creditBefore = 0

// allocations:

// JavaScript
// [
//   { chargeType: "monthly", chargeId: "chg_dec26_4b", amount: 3000 }
// ]
// creditClearedIds = []

// from allocations array if chargeType === " monthly" then creates monthlyIds by mapping chargeId
// from allocations array if chargeType === " extra" then creates extraIds by mapping chargeId
// monthlyIds = ["chg_dec26_4b"]

// extraIds = []

  const monthlyIds = allocations
    .filter((a) => a.chargeType === "monthly")
    .map((a) => a.chargeId);
  const extraIds = allocations
    .filter((a) => a.chargeType === "extra")
    .map((a) => a.chargeId);

  const [monthlyMeta, extraMeta, creditMeta, creditBalance, due] =
    await Promise.all([
      monthlyIds.length
        ? MonthlyCharge.find({ _id: { $in: monthlyIds } })
            .select("month year")
            .lean()
        : [],
      extraIds.length
        ? ExtraCharge.find({ _id: { $in: extraIds } })
            .select("label purpose")
            .lean()
        : [],
      creditClearedIds.length
        ? MonthlyCharge.find({ _id: { $in: creditClearedIds } })
            .select("month year amount")
            .lean()
        : [],
      getMemberCreditBalance(payment.member),
      getMemberDueSummary(payment.member),
    ]);

    // monthlyMeta = [{ _id: "chg_dec26_4b", month: 12, year: 2026 }]
    // extraMeta = [], creditMeta = [], creditBalance = 1500, due = { totalMonthlyDue: 0, totalExtraDue: 0, totalDue: 0 }

  const monthlyById = new Map(monthlyMeta.map((c) => [String(c._id), c]));
  // { _id: "chg_dec26_4b", month: 12, year: 2026 }
  const extraById = new Map(extraMeta.map((c) => [String(c._id), c]));  // Map(0)

  const appliedMonthly = allocations
    .filter((a) => a.chargeType === "monthly")
    .map((a) => {
      const c = monthlyById.get(String(a.chargeId));
      return c ? { year: c.year, month: c.month, amount: a.amount } : null;
    })
    .filter(Boolean)
    .sort((x, y) => x.year - y.year || x.month - y.month)
    .map((m) => ({
      label: `${MONTH_NAMES[m.month]} ${m.year}`,
      amount: m.amount,
    }));
  //  appliedMonthly = [{ label: "December 2026", amount: 3000 }]

  const appliedExtra = allocations
    .filter((a) => a.chargeType === "extra")
    .map((a) => {
      const c = extraById.get(String(a.chargeId));
      return c ? { label: c.label, detail: c.purpose, amount: a.amount } : null;
    })
    .filter(Boolean);

// appliedExtra = []
  const applied = [...appliedMonthly, ...appliedExtra];
  // applied = [{ label: "December 2026", amount: 3000 }]।
  const addedToCredit = payment.advanceAmount || 0;   // addedToCredit = 1500

  const creditUsed = [...creditMeta]
    .sort((x, y) => x.year - y.year || x.month - y.month)
    .map((c) => ({
      label: `${MONTH_NAMES[c.month]} ${c.year}`,
      amount: c.amount,
    }));

    // creditUsed = []

  // The money went ONLY to credit when nothing was applied to a charge.
  let kind = "standard";
  if (applied.length === 0 && addedToCredit > 0) {
    kind = creditUsed.length > 0 ? "completion" : "advance";
  }

  if (kind === "completion" && creditBefore == null) {
    throw new Error("A completion statement requires creditBefore");
  }

  const accounted = applied.reduce((s, a) => s + a.amount, 0) + addedToCredit;
  if (Math.abs(accounted - payment.amount) > 0.01) {
    console.warn(
      `[Statement] Payment ${payment._id}: lines add to ৳${accounted} but amount is ৳${payment.amount}`,
    );
  }

  // accounted = 3000 + 1500 = 4500, Math.abs(4500 - 4500) = 0

  return {
    kind,
    amount: payment.amount,
    receiptNumber,
    paidAt: paidAt ?? payment.paidAt ?? new Date(),
    applied,
    addedToCredit,
    creditUsed,
    creditBefore: creditBefore ?? 0,
    creditBalance,
    monthlyDue: due.totalMonthlyDue,
    extraDue: due.totalExtraDue,
    totalDue: due.totalDue,
  };
};

// {
//   kind: "standard",
//   amount: 4500,
//   receiptNumber: "RCP-2026-0091",
//   paidAt: new Date("2026-12-01T01:05:00.000Z"),
//   applied: [{ label: "December 2026", amount: 3000 }],
//   addedToCredit: 1500,
//   creditUsed: [],
//   creditBefore: 0,
//   creditBalance: 1500,
//   monthlyDue: 0,
//   extraDue: 0,
//   totalDue: 0
// }
