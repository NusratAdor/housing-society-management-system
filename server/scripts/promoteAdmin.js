// server/scripts/promoteAdmin.js
//
// FIRST-TIME SETUP, step 2 of 2: makes the founding admin an admin, after
// they registered on the live site with the seat from seedAdmin.js.
// Later admins are approved from the admin panel, not with this script.
//
// Usage: node scripts/promoteAdmin.js <membershipNo>
//
// The role change and its required audit are written in ONE transaction:
// either both happen or neither.

import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../configs/db.js";
import Member from "../models/Member.js";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";

const membershipNo = process.argv[2] ?? "";

const run = async () => {
  if (!/^\d+$/.test(membershipNo)) {
    console.error("❌ Usage: node scripts/promoteAdmin.js <membershipNo>");
    process.exitCode = 1;
    return;
  }

  await connectDB();

  const result = await runInTransactionWithRetry(async (session) => {
    const member = await Member.findOne({ membershipNo }).session(session);

    if (!member) return { error: `No member with membershipNo ${membershipNo}. Register on the site first.` };
    if (member.status !== "active") return { error: `Member ${membershipNo} is not active (${member.status}).` };
    if (member.role === "admin") return { member, alreadyAdmin: true };

    const before = { role: member.role, pendingAdmin: member.pendingAdmin };
    member.role = "admin";
    member.pendingAdmin = false;
    await member.save({ session });

    await writeAuditLog({
      action: "MEMBER_ROLE_CHANGED",
      performedBy: "SYSTEM_SEED",
      targetId: member._id,
      description: `Founding admin promoted via setup script: ${member.name} (${member.membershipNo})`,
      before,
      after: { role: "admin", pendingAdmin: false },
      session,
      required: true,
    });

    return { member };
  });

  if (result.error) {
    console.error(`❌ ${result.error}`);
    process.exitCode = 1;
  } else if (result.alreadyAdmin) {
    console.log("⚠️  Already an admin. Nothing to do.");
  } else {
    console.log(`✅ ${result.member.name} (${result.member.email}) is now an admin.`);
  }
};

run()
  .catch((error) => {
    console.error("❌ promoteAdmin failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
