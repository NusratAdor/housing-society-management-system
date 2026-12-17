// STAGING ONLY: run a scheduled email job now instead of waiting for its day.
//
//   node scripts/runTestJob.js reminders     -> queue this month's due reminders
//   node scripts/runTestJob.js credit-sweep  -> retry credit for members who hold
//                                              credit and have an unpaid month
//                                              (sends a shortfall email when the
//                                              credit is less than the month's fee)
//
// It only QUEUES; the running server sends the queue within 5 minutes
// (reminders and shortfall emails wait for 08:00 during 21:00–08:00 Dhaka).
// Safe to repeat: every email has a unique key, so a member never gets two
// reminders for one month or two shortfall emails for one charge.
//
// Refuses to run unless ALLOW_TEST_JOBS=true. Set that ONLY on staging: on
// production it would remind every real member early.
import "dotenv/config";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";
import connectDB from "../configs/db.js";

// Loaded only after the guard passes, so a refused run never loads app code.
const JOBS = {
  reminders: async (jobs) => jobs.queueDueReminders(),
  "credit-sweep": async (jobs) => ({ membersChecked: await jobs.runCreditSweep() }),
};

const run = async () => {
  if (process.env.ALLOW_TEST_JOBS !== "true") {
    throw new Error("Not allowed here: set ALLOW_TEST_JOBS=true (staging only).");
  }
  const name = process.argv[2];
  const job = JOBS[name];
  if (!job) {
    throw new Error(`Usage: node scripts/runTestJob.js <${Object.keys(JOBS).join("|")}>`);
  }
  await connectDB();
  const jobs = await import("../jobs/paymentJobs.js");
  const result = await job(jobs);
  console.log(`✅ ${name}:`, result);
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
    .catch((error) => {
      console.error("❌ runTestJob failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      await mongoose.connection.close().catch(() => {});
    });
}
