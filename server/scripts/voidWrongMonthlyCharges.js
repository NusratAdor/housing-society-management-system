// server/scripts/voidWrongMonthlyCharges.js
//
// ONE-OFF CLEAN-UP for bug F34 (fixed 2026-12): the daily billing run billed
// members for a month their seat says was already paid (paidThroughMonth).
//
// Usage (run from /server):
//   node scripts/voidWrongMonthlyCharges.js            → DRY RUN, changes nothing
//   node scripts/voidWrongMonthlyCharges.js --apply    → removes the listed charges
//
// A charge is removed ONLY if ALL of these are true:
//   - its member's claimed seat has paidThroughMonth >= the charge's month
//   - it is still "Unpaid"
//   - no PaymentAllocation points to it (no money ever touched it)
//   - no payment in progress (pending/verified/processing) selected it
// Anything else in that range (e.g. already Paid from credit) is only LISTED
// for a manual decision. Removal + its required audit run in ONE transaction.
//
// Deploy the F34 fix BEFORE running --apply, otherwise the next hourly billing
// run would create the same wrong charges again.

import "dotenv/config";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import connectDB from "../configs/db.js";
import MemberSeat from "../models/MemberSeat.js";
import Member from "../models/Member.js";
import MonthlyCharge from "../models/MonthlyCharge.js";
import PaymentAllocation from "../models/PaymentAllocation.js";
import Payment from "../models/Payment.js";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { toMonthKey } from "../utils/dateTime.js";

const APPLY = process.argv.includes("--apply");

export const findCandidates = async (session = null) => {
  const withSession = (query) => (session ? query.session(session) : query);

  const seats = await withSession(
    MemberSeat.find({ isClaimed: true }).select("membershipNo paidThroughMonth"),
  ).lean();
  const paidThroughByNo = new Map(seats.map((s) => [s.membershipNo, s.paidThroughMonth]));

  const members = await withSession(
    Member.find({ membershipNo: { $in: [...paidThroughByNo.keys()] } }).select(
      "_id name membershipNo",
    ),
  ).lean();
  const memberById = new Map(members.map((m) => [String(m._id), m]));

  const charges = await withSession(
    MonthlyCharge.find({ member: { $in: members.map((m) => m._id) } }).select(
      "member month year amount status",
    ),
  ).lean();

  const inRange = charges.filter((charge) => {
    const member = memberById.get(String(charge.member));
    const paidThrough = paidThroughByNo.get(member.membershipNo);
    return toMonthKey(charge) <= paidThrough;
  });
  if (inRange.length === 0) return { voidable: [], manual: [] };

  const ids = inRange.map((c) => c._id);
  // Sequential on purpose: one transaction session cannot run parallel operations.
  const allocated = await withSession(
    PaymentAllocation.distinct("chargeId", { chargeId: { $in: ids } }),
  );
  const inFlight = await withSession(
    Payment.distinct("pendingMonthlyIds", {
      status: { $in: ["pending", "verified", "processing"] },
      pendingMonthlyIds: { $in: ids },
    }),
  );
  const touched = new Set([...allocated, ...inFlight].map(String));

  const voidable = [];
  const manual = [];
  for (const charge of inRange) {
    const member = memberById.get(String(charge.member));
    const row = {
      chargeId: String(charge._id),
      memberId: String(charge.member),
      membershipNo: member.membershipNo,
      name: member.name,
      month: toMonthKey(charge),
      amount: charge.amount,
      status: charge.status,
      paidThroughMonth: paidThroughByNo.get(member.membershipNo),
    };
    if (charge.status === "Unpaid" && !touched.has(row.chargeId)) voidable.push(row);
    else manual.push(row);
  }
  return { voidable, manual };
};

const print = (title, rows) => {
  console.log(`\n${title}: ${rows.length}`);
  for (const r of rows) {
    console.log(
      `  #${r.membershipNo} ${r.name} — ${r.month} ৳${r.amount} ${r.status} ` +
        `(seat paid through ${r.paidThroughMonth}) charge ${r.chargeId}`,
    );
  }
};

const run = async () => {
  await connectDB();

  const preview = await findCandidates();
  print("Wrong charges that can be removed", preview.voidable);
  print("In the paid-through range but NOT removable (decide manually)", preview.manual);

  if (!APPLY) {
    console.log("\nDRY RUN — nothing changed. Re-run with --apply to remove the first list.");
    return;
  }
  if (preview.voidable.length === 0) {
    console.log("\nNothing to remove.");
    return;
  }

  const removed = await runInTransactionWithRetry(async (session) => {
    // Re-check inside the transaction: something may have changed since the preview.
    const { voidable } = await findCandidates(session);
    if (voidable.length === 0) return [];

    const result = await MonthlyCharge.deleteMany(
      { _id: { $in: voidable.map((r) => r.chargeId) }, status: "Unpaid" },
      { session },
    );
    if (result.deletedCount !== voidable.length) {
      throw new Error(
        `Expected to remove ${voidable.length} charge(s) but removed ${result.deletedCount}; rolled back.`,
      );
    }

    await writeAuditLog({
      action: "MONTHLY_CHARGE_VOIDED",
      performedBy: "SYSTEM_FIX",
      description:
        `Removed ${voidable.length} monthly charge(s) billed by mistake for months the ` +
        "member's seat was already paid through (bug F34).",
      before: { charges: voidable },
      metadata: { reason: "F34 billing run ignored seat paidThroughMonth", count: voidable.length },
      session,
      required: true,
    });

    return voidable;
  });

  print("\n✅ Removed", removed);
};

// Run only when executed directly (tests import findCandidates).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run()
  .catch((error) => {
    console.error("❌ voidWrongMonthlyCharges failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
