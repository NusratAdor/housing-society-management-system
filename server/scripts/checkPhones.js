// READ-ONLY check: lists stored phone numbers that the stricter phone rule
// (full number ranges, libphonenumber-js/max) no longer accepts.
// It never writes. Run it once on a database before or after deploying:
//
//   node scripts/checkPhones.js
//
// Why it matters: a member whose saved nominee phone is now invalid can still
// log in and pay, but must correct that number the next time they save their
// profile. Fix the listed numbers with the office first.
import "dotenv/config";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import connectDB from "../configs/db.js";
import Member from "../models/Member.js";
import MemberSeat from "../models/MemberSeat.js";
import { normalizePhone } from "../utils/phoneUtils.js";

const bad = (phone) => Boolean(phone) && !normalizePhone(phone);

export const findInvalidPhones = async () => {
  const [members, seats] = await Promise.all([
    Member.find({}, "membershipNo name phone nominee.phone status").lean(),
    MemberSeat.find({}, "membershipNo registeredPhone status").lean(),
  ]);

  const rows = [];
  for (const m of members) {
    if (bad(m.phone)) rows.push({ where: "member phone", membershipNo: m.membershipNo, phone: m.phone, status: m.status });
    if (bad(m.nominee?.phone)) rows.push({ where: "nominee phone", membershipNo: m.membershipNo, phone: m.nominee.phone, status: m.status });
  }
  for (const s of seats) {
    if (bad(s.registeredPhone)) rows.push({ where: "seat phone", membershipNo: s.membershipNo, phone: s.registeredPhone, status: s.status });
  }
  return rows;
};

const run = async () => {
  await connectDB();
  const rows = await findInvalidPhones();
  if (rows.length === 0) {
    console.log("✅ All stored phone numbers are valid.");
    return;
  }
  console.log(`⚠️  ${rows.length} stored phone number(s) are not valid:`);
  console.table(rows);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((error) => {
      console.error("❌ checkPhones failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.connection.close().catch(() => {});
    });
}
