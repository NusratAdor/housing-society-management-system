// server/scripts/seedSuperAdmin.js
//
// FIRST-TIME SETUP: creates the founding Super Admin seat. It becomes active
// when that person signs in with Clerk using this exact (verified) email.
// Later Super Admins / Content Managers are invited from the app.
//
// Usage: node scripts/seedSuperAdmin.js <email>
//
// The seat and its required audit are written in ONE transaction.

import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../configs/db.js";
import StaffAccount from "../models/StaffAccount.js";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";

const email = (process.argv[2] ?? "").trim().toLowerCase();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const run = async () => {
  if (!EMAIL_PATTERN.test(email)) {
    console.error("❌ Usage: node scripts/seedSuperAdmin.js <email>");
    process.exitCode = 1;
    return;
  }

  await connectDB();

  const existing = await StaffAccount.findOne({ role: "super_admin", active: true })
    .select("email")
    .lean();
  if (existing) {
    console.error(`❌ An active Super Admin already exists (${existing.email}).`);
    process.exitCode = 1;
    return;
  }

  const staff = await runInTransactionWithRetry(async (session) => {
    const [created] = await StaffAccount.create(
      [{ email, role: "super_admin", assignedBy: "SYSTEM_SEED", active: true }],
      { session },
    );

    await writeAuditLog({
      action: "STAFF_INVITED",
      performedBy: "SYSTEM_SEED",
      targetId: created._id,
      description: `Founding Super Admin seeded: ${created.email}`,
      after: { email: created.email, role: "super_admin" },
      session,
      required: true,
    });

    return created;
  });

  console.log(`✅ Super Admin seat created for ${staff.email}.`);
  console.log("Sign in with that exact Clerk account (verified email) to activate it.");
};

run()
  .catch((error) => {
    console.error(
      "❌ seedSuperAdmin failed:",
      error.code === 11000 ? "this email already has an active staff account." : error.message,
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
