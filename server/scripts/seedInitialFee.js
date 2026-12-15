// server/scripts/seedInitialFee.js
//
// FIRST-TIME SETUP: the "genesis" monthly fee, effective 2020-01. It prices
// every historical month before the first fee change made in the admin
// panel. Run it BEFORE importing seats / opening registration, because
// registration creates back-dated monthly charges using these fees.
//
// Usage: node scripts/seedInitialFee.js <amount>
//   node scripts/seedInitialFee.js 500
//
// If the fee history has more than one fee or starts before 2020, use
// scripts/seedFeeHistory.js instead (e.g. 2015-07=100 2021-07=300).

import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../configs/db.js";
import FeeHistory from "../models/FeeHistory.js";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";

// Before any membership month in the seat CSV.
const GENESIS_DATE = new Date(Date.UTC(2020, 0, 1));
const amount = Number(process.argv[2]);

const run = async () => {
  if (!Number.isFinite(amount) || amount < 1) {
    console.error("❌ Usage: node scripts/seedInitialFee.js <amount>   (e.g. 500)");
    process.exitCode = 1;
    return;
  }

  await connectDB();

  const existingGenesis = await FeeHistory.findOne({ effectiveFrom: GENESIS_DATE }).lean();
  if (existingGenesis) {
    console.error(
      `❌ A genesis fee already exists (৳${existingGenesis.amount}). First-time setup only.`,
    );
    process.exitCode = 1;
    return;
  }

  if (await FeeHistory.exists({})) {
    console.log("⚠️  FeeHistory already has later records; adding the genesis record before them.");
  }

  const record = await runInTransactionWithRetry(async (session) => {
    const [created] = await FeeHistory.create(
      [
        {
          amount,
          effectiveFrom: GENESIS_DATE,
          createdBy: "SYSTEM_SEED",
          reason: "Genesis fee — covers all historical months before digital launch",
        },
      ],
      { session },
    );

    await writeAuditLog({
      action: "FEE_CHANGED",
      performedBy: "SYSTEM_SEED",
      targetId: created._id,
      description: `Genesis monthly fee set to ৳${amount}, effective from 2020-01-01`,
      after: { amount, effectiveFrom: created.effectiveFrom },
      metadata: { genesis: true },
      session,
      required: true,
    });

    return created;
  });

  console.log(`✅ Genesis fee: ৳${record.amount}, effective from 2020-01-01.`);
};

run()
  .catch((error) => {
    console.error("❌ seedInitialFee failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
