// server/scripts/seedFeeHistory.js
//
// FIRST-TIME SETUP: the full monthly-fee history, before any member registers.
// Registration prices every back-dated month with the fee of THAT month, so
// the history must be complete first.
//
// Usage: node scripts/seedFeeHistory.js <YYYY-MM>=<amount> [<YYYY-MM>=<amount> ...]
//   node scripts/seedFeeHistory.js 2015-07=100 2021-07=300
//     → ৳100 from July 2015, ৳300 from July 2021 (and from then on).
//
// Each fee is effective from the 1st of its month. The first month is the
// start of the history: a seat's paidThroughMonth can be at most one month
// before it (2015-06 in the example).
//
// Safety: runs only on an EMPTY fee history and when NO monthly charge exists,
// so prices of months already billed can never be rewritten. Everything is
// written in one transaction with one FEE_CHANGED audit per fee: all or nothing.
// Later changes are made in the admin panel (Fee settings).

import "dotenv/config";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import connectDB from "../configs/db.js";
import FeeHistory from "../models/FeeHistory.js";
import MonthlyCharge from "../models/MonthlyCharge.js";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { getDhakaDateParts, toMonthKey } from "../utils/dateTime.js";
import { isWholeTaka } from "../utils/money.js";
import { MAX_MONTHLY_FEE } from "../configs/paymentConfig.js";

const USAGE = "Usage: node scripts/seedFeeHistory.js 2015-07=100 2021-07=300";

// Returns { entries } sorted by month, or { error }.
export const parseFeeArgs = (args, currentMonthKey) => {
  if (args.length === 0) return { error: USAGE };

  const entries = [];
  for (const arg of args) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])=(\d+)$/.exec(String(arg).trim());
    if (!match) return { error: `"${arg}" is not YYYY-MM=amount. ${USAGE}` };

    const [, y, m, a] = match;
    const amount = Number(a);
    const monthKey = `${y}-${m}`;
    if (!isWholeTaka(amount) || amount < 1 || amount > MAX_MONTHLY_FEE) {
      return { error: `${monthKey}: fee must be a whole number from 1 to ${MAX_MONTHLY_FEE}` };
    }
    if (monthKey > currentMonthKey) {
      return { error: `${monthKey} is in the future. Schedule future changes in Fee settings.` };
    }
    entries.push({ monthKey, amount, year: Number(y), month: Number(m) });
  }

  entries.sort((a, b) => a.monthKey.localeCompare(b.monthKey));
  for (let i = 1; i < entries.length; i += 1) {
    if (entries[i].monthKey === entries[i - 1].monthKey) {
      return { error: `${entries[i].monthKey} is given twice` };
    }
    if (entries[i].amount === entries[i - 1].amount) {
      return {
        error: `${entries[i].monthKey}: same fee as before (৳${entries[i].amount}); it is not a change`,
      };
    }
  }
  return { entries };
};

const run = async () => {
  const { year, month } = getDhakaDateParts();
  const parsed = parseFeeArgs(process.argv.slice(2), toMonthKey({ year, month }));
  if (parsed.error) {
    console.error(`❌ ${parsed.error}`);
    process.exitCode = 1;
    return;
  }

  await connectDB();

  const created = await runInTransactionWithRetry(async (session) => {
    // Checked inside the transaction, so a concurrent run cannot slip in.
    const [hasFee, hasCharge] = await Promise.all([
      FeeHistory.exists({}).session(session),
      MonthlyCharge.exists({}).session(session),
    ]);
    if (hasFee) {
      throw new Error("Fee history already exists. This script is for first-time setup only.");
    }
    if (hasCharge) {
      throw new Error("Monthly charges already exist. Past fees can no longer be set.");
    }

    const records = await FeeHistory.create(
      parsed.entries.map((e, i) => ({
        amount: e.amount,
        effectiveFrom: new Date(Date.UTC(e.year, e.month - 1, 1)),
        createdBy: "SYSTEM_SEED",
        reason: i === 0 ? "Fee history start (office records)" : "Fee change (office records)",
      })),
      { session, ordered: true },
    );

    for (const [i, record] of records.entries()) {
      await writeAuditLog({
        action: "FEE_CHANGED",
        performedBy: "SYSTEM_SEED",
        targetId: record._id,
        description:
          i === 0
            ? `Fee history starts: ৳${record.amount} from ${parsed.entries[i].monthKey}`
            : `Monthly fee changed from ৳${records[i - 1].amount} to ৳${record.amount}, ` +
              `effective ${parsed.entries[i].monthKey}`,
        before: i === 0 ? undefined : { amount: records[i - 1].amount },
        after: { amount: record.amount, effectiveFrom: record.effectiveFrom },
        metadata: { seed: true },
        session,
        required: true,
      });
    }
    return records;
  });

  for (const [i, r] of created.entries()) {
    console.log(`✅ ৳${r.amount} from ${parsed.entries[i].monthKey}`);
  }
  const first = parsed.entries[0];
  const before = new Date(Date.UTC(first.year, first.month - 2, 1));
  console.log(
    `Seat paidThroughMonth can now be from ${toMonthKey({
      year: before.getUTCFullYear(),
      month: before.getUTCMonth() + 1,
    })} onward.`,
  );
};

// Only when run directly (the parser is imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((error) => {
      console.error("❌ seedFeeHistory failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.connection.close().catch(() => {});
    });
}
