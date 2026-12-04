// server/scripts/seedAdmin.js
//
// FIRST-TIME SETUP, step 1 of 2: creates the seat the founding admin will
// register with. (Seats are normally imported from the CSV by an admin;
// the first admin needs one before any admin exists.)
//
// Usage (use the REAL details of the founding admin):
//   node scripts/seedAdmin.js <membershipNo> <phone> <paidThroughMonth YYYY-MM>
//   node scripts/seedAdmin.js 123 01712345678 2026-11
//
// paidThroughMonth matters: registration creates a monthly charge for every
// month AFTER it. A wrong old value gives the admin years of fake dues.
//
// Then: sign up on the LIVE site with that membership number + phone,
// and run scripts/promoteAdmin.js <membershipNo>.

import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../configs/db.js";
import Member from "../models/Member.js";
import MemberSeat from "../models/MemberSeat.js";
import { normalizePhone } from "../utils/phoneUtils.js";
import { isFutureDhakaMonth } from "../utils/dateTime.js";

const [membershipNo = "", rawPhone = "", paidThroughMonth = ""] = process.argv.slice(2);

const fail = (message) => {
  console.error(`❌ ${message}`);
  console.error("Usage: node scripts/seedAdmin.js <membershipNo> <phone> <paidThroughMonth YYYY-MM>");
  process.exit(1);
};

const run = async () => {
  if (!/^\d+$/.test(membershipNo)) fail("membershipNo must be digits only.");

  const registeredPhone = normalizePhone(rawPhone);
  if (!registeredPhone) fail(`"${rawPhone}" is not a valid phone number.`);

  const month = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(paidThroughMonth);
  if (!month) fail("paidThroughMonth must be YYYY-MM.");
  if (isFutureDhakaMonth(Number(month[1]), Number(month[2]))) {
    fail("paidThroughMonth cannot be in the future.");
  }

  await connectDB();

  const existingAdmin = await Member.findOne({ role: "admin" }).select("email").lean();
  if (existingAdmin) fail(`An admin already exists (${existingAdmin.email}). Not needed.`);

  const existingSeat = await MemberSeat.findOne({ membershipNo }).lean();
  if (existingSeat) {
    console.log(
      `⚠️  Seat ${membershipNo} already exists (claimed: ${existingSeat.isClaimed}). Nothing created.`,
    );
    return;
  }

  await MemberSeat.create({ membershipNo, registeredPhone, paidThroughMonth, isClaimed: false });
  console.log(`✅ Seat ${membershipNo} created (phone ${registeredPhone}, paid through ${paidThroughMonth}).`);
  console.log(`Next: sign up on the live site, then run: node scripts/promoteAdmin.js ${membershipNo}`);
};

run()
  .catch((error) => {
    console.error("❌ seedAdmin failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
