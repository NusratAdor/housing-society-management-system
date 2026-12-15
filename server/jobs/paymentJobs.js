// server/jobs/paymentJobs.js
//
// Scheduled payment-related jobs for GOMCS.
//
// Responsibilities:
//   1. Create/catch up monthly maintenance charges.
//   2. Create the monthly payment notification once charges are created.
//   3. Queue due-reminder notifications/emails on the configured reminder day.
//   4. Recover abandoned admin-confirmation locks on payments.
//   5. Dispatch queued emails within the configured daily limits.
//
// Architecture:
//   - Business logic stays in services.
//   - This file only orchestrates scheduled work.
//   - Monthly charges are idempotent at the service/database layer.
//   - Email sending is sequential and confirmation-first.
//   - All scheduled jobs run in Asia/Dhaka time.
//
// Current deployment assumption:
//   - Single application instance.
//   - MongoDB is the source of truth.
//   - No Redis/BullMQ/distributed scheduler is required at this scale.
//
// CHANGE (Batch A — FIX-E01, E03, E04, E05):
//   E01  sendQueueItem separates "hand the email to Resend" from "record it as
//        sent". The queue item id is sent to Resend as an idempotency key, and
//        a failed "mark sent" write is retried on its own: it never re-sends
//        and never burns an email retry.
//   E03  The live balance lookup for due reminders is now inside the error
//        handling, so one bad reminder is retried/failed on its own instead of
//        aborting the whole dispatch cycle.
//   E04  Reminder emails carry a dedupeKey (member + month). The unique index
//        on EmailQueueItem.dedupeKey makes "one reminder per member per month"
//        a database guarantee, not an if-check.
//   E05  The reminder in-app notification uses an eventKey (member + month)
//        through paymentNotificationService, like every other financial notice.
//
// CHANGE (Batch B/C — FIX-E02, E06, E08):
//   E02  A transient failure (network, Resend 5xx, rate/quota limit, missing
//        config) keeps the email pending and is retried every cycle for up to
//        ~23 h (inside Resend's 24 h idempotency window, so a retry can never
//        deliver twice). The 23 h are counted from the FIRST failed attempt,
//        not from queue time (a reminder may wait days in the queue before
//        its first attempt). Only permanent errors use the 3-attempt cap. A short
//        Resend outage no longer fails payment confirmations for ever.
//   E06  Reminders are QUEUED ONCE per month, on the reminder day, and then
//        SENT across the rest of the month in queue order (FIFO) within the
//        daily caps. A per-month "run completed" marker (Counter
//        "due_reminder_run:YYYY-MM") makes the 09:00 job a catch-up only: if
//        the server was down on the reminder day, or the run did not finish,
//        the next day's job queues the month; once it has completed, later days
//        do nothing (a member who first owes later in the month is NOT
//        reminded this month — that is the business rule).
//        Reminders still pending when the month ends are marked "skipped"
//        (their text says "before the end of this month").
//   E08  A credit-shortfall email is re-checked at send time: if that month is
//        no longer Unpaid, the email is skipped (no stale "Action required").
//

import cron from "node-cron";

import Member from "../models/Member.js";
import Payment from "../models/Payment.js";
import { CASH_PAYMENT } from "../utils/paymentFilters.js";
import EmailQueueItem from "../models/EmailQueueItem.js";

import { createMonthlyChargesForMonth } from "../services/chargeService.js";
import { settleOpenSession } from "../services/sslCommerzService.js";
import { getMemberDueBreakdown } from "../services/paymentService.js";

import {
  enqueueEmail,
  getSentTodayCount,
  getSentTodayCountByType,
} from "../services/emailQueueService.js";

import {
  sendPaymentConfirmationEmail,
  sendAdvancePaymentConfirmationEmail,
  sendCreditAppliedEmail,
  sendCreditShortfallEmail,
  sendDueReminderEmail,
} from "../services/emailService.js";

import { notifyDueReminder } from "../services/paymentNotificationService.js";

import {
  getDhakaDateParts,
  getDhakaHour,
  getStartOfDhakaMonth,
  toMonthKey,
} from "../utils/dateTime.js";
import Counter from "../models/Counter.js";

import MonthlyCharge from "../models/MonthlyCharge.js";
import mongoose from "mongoose";
import {
  reconcileMemberCredit,
  getMemberCreditBalance,
} from "../services/creditService.js";
import { keepStorageActive } from "../services/documentStorageService.js";



// ============================================================================
// CONFIGURATION
// ============================================================================

const TIMEZONE = "Asia/Dhaka";

// Total emails per Resend (UTC) day. Default 90 fits Resend Free (100/day)
// and leaves 10 for contact-form emails, which are sent outside this queue
// (and capped at 10/day in contactRoutes). On Resend Pro (no daily limit)
// raise it with EMAIL_DAILY_CAP, e.g. 1000.
const SAFE_DAILY_CAP = (() => {
  const value = Number(process.env.EMAIL_DAILY_CAP);
  return Number.isInteger(value) && value > 0 ? value : 90;
})();
const REMINDER_DAILY_CAP = 70;
// Credit-applied notices are informational. Capping them keeps room in the
// daily budget for payment receipts (a 1st-of-month burst can't starve them).
const CREDIT_APPLIED_DAILY_CAP = 50;

// Permanent errors (bad address, invalid request): give up after this many.
const MAX_RETRY_ATTEMPTS = 3;

// Backoff after a failed attempt: 5, 10, 20, 40, then every 60 minutes.
// Before: every failed item was retried every 5 minutes (≈276 calls per item
// over a 23 h outage) and failing items sat at the head of every batch.
const RETRY_BASE_MINUTES = 5;
const RETRY_MAX_MINUTES = 60;
const retryDelayMs = (attempt) =>
  Math.min(RETRY_BASE_MINUTES * 2 ** (attempt - 1), RETRY_MAX_MINUTES) * 60 * 1000;

// Only items whose backoff has passed (or that never failed) are due.
const dueNow = () => ({ nextAttemptAt: { $not: { $gt: new Date() } } });

// "rahim.uddin@gmail.com" -> "ra***@gmail.com" (logs are not a mailbox list).
const maskEmail = (email) => {
  const [user = "", domain = ""] = String(email ?? "").split("@");
  return domain ? `${user.slice(0, 2)}***@${domain}` : "***";
};

// Transient errors (outage, rate limit): keep retrying while the queue item is
// younger than this. MUST stay below 24 h — Resend forgets an idempotency key
// after 24 h, and after that a retry could deliver the same email twice.
const MAX_TRANSIENT_RETRY_AGE_MS = 23 * 60 * 60 * 1000;

// Small delay between provider requests.
// Helps avoid sending a burst of requests in one tight loop.
const SEND_GAP_MS = 120;

// If the email was accepted by Resend but the database write that records it
// as "sent" fails, retry only that write a few times, quickly.
const MARK_SENT_ATTEMPTS = 3;
const MARK_SENT_RETRY_DELAY_MS = 250;

// A payment stuck in "processing" beyond this period is treated as
// an abandoned admin-confirmation lock and released back to "verified".
const STALE_PROCESSING_MINUTES = 10;

// A checkout session the member never completed. SSLCommerz sessions are
// short-lived; after this long the member cannot still be paying.
const STALE_PENDING_MINUTES = 60;

const CONFIRMATION_TYPES = ["payment_confirmation", "advance_confirmation"];

// Prevents overlapping email-dispatch executions inside this Node process.
//
// This is intentionally in-memory because the current GOMCS deployment
// is designed around a single application instance.
//
// If the application is later scaled to multiple instances, this should
// be replaced with distributed coordination rather than relying on this flag.
let emailDispatchRunning = false;

const QUIET_HOURS_START = 21; // 9 PM Dhaka
const QUIET_HOURS_END = 8; // 8 AM Dhaka
export const isQuietHour = (date = new Date()) => {
  const hour = getDhakaHour(date);
  return hour >= QUIET_HOURS_START || hour < QUIET_HOURS_END;
};

const getLastDayOfMonth = (year, month) => {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));


// Builds the reminder's one-per-month key, e.g.
//   reminderDedupeKey("65f0...45ab", "2026-12") -> "due_reminder:65f0...45ab:2026-12"
// A unique index on EmailQueueItem.dedupeKey turns this into a database rule:
// the same member can never have two reminder emails queued for one month.
const reminderDedupeKey = (memberId, monthKey) =>
  `due_reminder:${memberId}:${monthKey}`;


// Hands ONE queued email to Resend. Throws if Resend does not confirm.
// The queue item _id is the idempotency key: if this exact email is submitted
// again (crash, restart, failed "mark sent" write), Resend does not deliver it
// a second time (it remembers the key for 24 hours).
const deliverQueueItem = async (item) => {
  const args = {
    to: item.to,
    ...item.payload,
    idempotencyKey: String(item._id),
  };

  if (item.type === "payment_confirmation") {
    return sendPaymentConfirmationEmail(args);
  }
  if (item.type === "advance_confirmation") {
    return sendAdvancePaymentConfirmationEmail(args);
  }
  if (item.type === "due_reminder") {
    return sendDueReminderEmail(args);
  }
  if (item.type === "credit_applied") {
    return sendCreditAppliedEmail(args);
  }
  if (item.type === "credit_shortfall") {
    return sendCreditShortfallEmail(args);
  }

  throw new Error(`Unsupported email queue type: ${item.type}`);
};


// Records "sent" ONLY after Resend confirmed the email. If the database write
// fails we retry just this write; we never re-send from here.
// Returns true when recorded. On false the row stays "pending" and the next
// dispatch cycle re-submits it with the SAME idempotency key, so Resend still
// delivers it only once and the row is then marked "sent".
const markQueueItemSent = async (item) => {
  for (let attempt = 1; attempt <= MARK_SENT_ATTEMPTS; attempt++) {
    try {
      await EmailQueueItem.updateOne(
        {
          _id: item._id,
          status: "pending",
        },
        {
          $set: {
            status: "sent",
            sentAt: new Date(),
          },
        },
      );

      //     {
      //   _id: "eq_90412",
      //   status: "sent",
      //   retryCount: 0,
      //   sentAt: "2026-12-01T09:00:00.000Z"
      // }

      return true;
    } catch (error) {
      console.error(
        `[EmailQueue] Could not record item ${item._id} as sent ` +
          `(attempt ${attempt}/${MARK_SENT_ATTEMPTS}):`,
        error.message,
      );
      if (attempt < MARK_SENT_ATTEMPTS) await sleep(MARK_SENT_RETRY_DELAY_MS);
    }
  }

  console.error(
    `[EmailQueue] Email to ${maskEmail(item.to)} (type=${item.type}) WAS accepted by Resend ` +
      `but could not be recorded as sent. It stays pending and will be ` +
      `re-submitted with the same idempotency key (no second delivery).`,
  );
  return false;
};


// Marks a pending item "skipped" (not sent, not failed) with a reason.
const markQueueItemSkipped = (item, reason) =>
  EmailQueueItem.updateOne(
    { _id: item._id, status: "pending" },
    { $set: { status: "skipped", error: reason } },
  );


// FIX-E08: is this credit-shortfall email still true? The queued payload has no
// chargeId, but its dedupeKey is "CREDIT_SHORT:<chargeId>" (creditService).
// If that month is no longer Unpaid (member paid, credit covered it, charge
// removed) the "Action required: pay X" email must not go out.
// Returns true when unknown, so an old/odd row is still sent as before.
// Send-time truth for a credit-shortfall email. Returns null when it must
// not be sent any more, otherwise the LIVE recipient and numbers:
//   - month already paid / charge removed           -> null
//   - member no longer active                         -> null
//   - credit now 0 (a normal due: the reminder covers it) or credit now
//     covers the fee (it is being applied)           -> null
//   - otherwise remaining = fee − credit NOW (credit may have changed since
//     the email was queued, e.g. a payment turned into credit)
const getLiveShortfallPayload = async (item) => {
  const chargeId =
    item.payload?.chargeId ??
    (typeof item.dedupeKey === "string" && item.dedupeKey.startsWith("CREDIT_SHORT:")
      ? item.dedupeKey.slice("CREDIT_SHORT:".length)
      : null);

  // Legacy item without a charge reference: send as queued.
  if (!chargeId || !mongoose.isValidObjectId(chargeId)) return {};

  const charge = await MonthlyCharge.findById(chargeId)
    .select("status member amount")
    .lean();
  if (charge?.status !== "Unpaid") return null;

  const member = await Member.findById(charge.member).select("status email name").lean();
  if (member?.status !== "active" || !member.email) return null;

  const creditBalance = await getMemberCreditBalance(charge.member);
  if (creditBalance <= 0 || creditBalance >= charge.amount) return null;

  return {
    to: member.email,
    payload: {
      name: member.name,
      feeAmount: charge.amount,
      creditBalance,
      amount: charge.amount - creditBalance,
    },
  };
};


// FIX-E02: can this failure heal by itself? emailService marks Resend/config
// errors with `transient`; database errors (e.g. the live balance lookup) are
// transient too. Anything else (a code bug, bad data) is permanent.
const isTransientError = (error) =>
  error?.transient === true ||
  (typeof error?.name === "string" && error.name.startsWith("Mongo"));


// A real send failure: count the attempt and either keep the item pending for
// the next cycle or give up after MAX_RETRY_ATTEMPTS. Never throws, so a
// database hiccup here cannot abort the rest of the dispatch cycle.
const recordSendFailure = async (item, error) => {
  const nextRetryCount = (item.retryCount || 0) + 1;

  const transient = isTransientError(error);
  const now = new Date();
  // Resend's 24 h idempotency window starts at the first request, so the
  // retry age is measured from the first failed attempt (set below).
  const firstAttemptAt = item.firstAttemptAt ? new Date(item.firstAttemptAt) : now;
  const ageMs = now.getTime() - firstAttemptAt.getTime();

  // Transient: retry until the item is ~23 h old. Permanent: 3 attempts.
  const shouldRetry = transient
    ? ageMs < MAX_TRANSIENT_RETRY_AGE_MS
    : nextRetryCount < MAX_RETRY_ATTEMPTS;

  try {
    await EmailQueueItem.updateOne(
      {
        _id: item._id,
        status: "pending",
      },
      {
        $set: {
          status: shouldRetry ? "pending" : "failed",
          retryCount: nextRetryCount,
          error: error.message,
          ...(shouldRetry
            ? { nextAttemptAt: new Date(now.getTime() + retryDelayMs(nextRetryCount)) }
            : {}),
        },
        // Set once; an earlier value is kept.
        $min: { firstAttemptAt },
      },
    );
  } catch (updateError) {
    console.error(
      `[EmailQueue] Could not record failure for item ${item._id}:`,
      updateError.message,
    );
  }

  console.error(
    `[EmailQueue] Send failed for ${maskEmail(item.to)} ` +
      `(type=${item.type}, attempt=${nextRetryCount}, ` +
      `${transient ? "transient" : "permanent"}, ` +
      `${shouldRetry ? "will retry" : "gave up"}):`,
    error.message,
  );

  return false;
};


// Returns true (sent), false (failed, retry/failed recorded) or null (skipped:
// a reminder whose dues are already paid). It does not throw.
const sendQueueItem = async (item) => {
  let emailItem = item;

  try {
    if (item.type === "due_reminder" && item.payload?.memberId) {
      const live = await getLiveReminderPayload(item.payload.memberId);



      if (!live) {
        await markQueueItemSkipped(item, "No dues outstanding (or member inactive) at send time");
        return null; // neither sent nor failed
      }
      const { to, ...livePayload } = live;
      emailItem = { ...item, to, payload: { ...item.payload, ...livePayload } };
    }

    if (item.type === "credit_shortfall") {
      const live = await getLiveShortfallPayload(item);
      if (!live) {
        await markQueueItemSkipped(item, "Shortfall no longer applies at send time");
        return null;
      }
      emailItem = {
        ...item,
        to: live.to ?? item.to,
        payload: { ...item.payload, ...(live.payload ?? {}) },
      };
    }

    await deliverQueueItem(emailItem);
  } catch (error) {
    // Includes a failed live-balance lookup: it counts as one attempt for THIS
    // item only, instead of aborting the whole cycle (FIX-E03).
    return recordSendFailure(item, error);
  }

  // Resend confirmed the email. From here on we never re-send (FIX-E01).
  await markQueueItemSent(item);
  return true;
};


export const runMonthlyChargeJob = async (month, year) => {
  const result = await createMonthlyChargesForMonth({
    month,
    year,
    performedBy: "SYSTEM",
  });



  console.info(
    `[Cron] Monthly charges: ` +
      `created=${result.created}, ` +
      `skipped=${result.skipped}, ` +
      `fee=৳${result.fee}, ` +
      `month=${month}/${year}`,
  );

  // [Cron] Monthly charges:
// created=120, skipped=5, fee=৳500, month=12/2026


  // The member-facing "fee added" notification is created inside
  // createMonthlyChargesForMonth (idempotent, and before credit is applied).
  return result;
};


// let's say
// unpaidMonthlyCharges = [
//   { month: 8, year: 2026, amount: 500 },
//   { month: 9, year: 2026, amount: 500 }
// ];

// creditBalance = 200;
const computeCreditShortfall = (
  unpaidMonthlyCharges = [],
  creditBalance = 0,
) => {
  const oldest = unpaidMonthlyCharges[0];
  return oldest && creditBalance > 0 && creditBalance < oldest.amount
    ? oldest.amount - creditBalance
    : 0;
};

// What the member owes RIGHT NOW. Queued reminders can wait hours for the
// daily budget; the member may have paid in between.
const getLiveReminderPayload = async (memberId) => {
  // A member removed after the reminder was queued must not get it, and a
  // changed email (Clerk sync) must be used.
  const member = await Member.findById(memberId).select("status email").lean();
  if (member?.status !== "active" || !member.email) return null;

  const [breakdown, creditBalance] = await Promise.all([
    getMemberDueBreakdown(memberId),  

    getMemberCreditBalance(memberId), // -> 500
  ]);
  if (breakdown.totalDue === 0) return null;

  return {
    to: member.email,
    totalDue: breakdown.totalDue,
    totalMonthlyDue: breakdown.totalMonthlyDue,
    totalExtraDue: breakdown.totalExtraDue,
    unpaidMonths: breakdown.unpaidMonthlyCharges,
    unpaidCharges: breakdown.unpaidExtraCharges,
    creditBalance,
    creditShortfall: computeCreditShortfall(
      breakdown.unpaidMonthlyCharges,
      creditBalance,
    ),
  };
};





// Safety net: re-tries credit application for members who hold credit and have
// an unpaid month (e.g. a reconciliation that failed right after an approval).
// Idempotent: applied credit never reapplies; messages are de-duplicated.
export const runCreditSweep = async () => {
  const withCredit = await Payment.distinct("member", {
    advanceAmount: { $gt: 0 },
    status: "completed",
  });

//   withCredit = [
//   "M001",
//   "M003"
// ];
  if (withCredit.length === 0) return 0;

  const needing = await MonthlyCharge.distinct("member", {
    member: { $in: withCredit },
    status: "Unpaid",
  });






  for (const memberId of needing) {
    try {
      await reconcileMemberCredit(memberId);  // await reconcileMemberCredit("M001");
    } catch (error) {
      console.error(
        `[Cron] Credit sweep failed for member ${memberId}:`,
        error.message,
      );
    }
  }
  return needing.length;   // 1
};


// Queues ONE reminder (in-app notice + email) per member who still owes money,
// at most once per calendar month (Asia/Dhaka). Safe to run twice: both the
// notification (eventKey) and the email (dedupeKey) are protected by unique
// indexes, so a repeated, overlapping or late run creates nothing new.
export const queueDueReminders = async () => {
  const { year, month } = getDhakaDateParts();
  const monthKey = `${year}-${String(month).padStart(2, "0")}`; // "2026-12"

  const members = await Member.find({
    status: "active",
  })


    .select("_id clerkUserId name email")
    .lean();

  // One query (instead of one per member) tells us whose reminder email is
  // already queued/sent/failed this month, in any status.
  const existingReminders = await EmailQueueItem.find({
    type: "due_reminder",
    dedupeKey: {
      $in: members.map((member) => reminderDedupeKey(member._id, monthKey)),
    },
  })
    .select("dedupeKey")
    .lean();
  const alreadyQueuedKeys = new Set(
    existingReminders.map((reminder) => reminder.dedupeKey),
  );

  let queued = 0; // number of items queued
  let skipped = 0; // number of items skipped (because no outstanding balance)
  let alreadyQueued = 0; // reminder already exists for this member and month
  let queueFailed = 0; // number of items that failed to be queued 

  for (const member of members) {
    // Reminder already queued this month (an earlier, unfinished run): nothing
    // to do, and no balance lookup.
    if (member.email && alreadyQueuedKeys.has(reminderDedupeKey(member._id, monthKey))) {
      alreadyQueued++;
      continue;
    }

    try {
      const breakdown = await getMemberDueBreakdown(member._id);



      // No outstanding balance.
      if (breakdown.totalDue === 0) {
        skipped++;
        continue;
      }

      // ---------------------------------------------------------------
      // In-app notification (once per member per month, via eventKey)
      // ---------------------------------------------------------------

      // A member without a clerkUserId is skipped: a null id would turn this
      // into a broadcast to every member.
      if (member.clerkUserId) {
        try {
          await notifyDueReminder({
            clerkUserId: member.clerkUserId,
            memberId: String(member._id),
            year,
            month,
            totalDue: breakdown.totalDue,
          });
        } catch (notificationError) {
          // A notification failure should not prevent the email reminder
          // from being queued.
          console.error(
            `[Cron] Notification failed for ${member.clerkUserId}:`,
            notificationError.message,
          );
        }
      }

      // ---------------------------------------------------------------
      // Email queue (once per member per month, via dedupeKey)
      // ---------------------------------------------------------------

      if (member.email) {
        // (Already-queued members were skipped at the top of the loop.)
        const dedupeKey = reminderDedupeKey(member._id, monthKey);

        const creditBalance = await getMemberCreditBalance(member._id); // creditBalance = 200;
        const creditShortfall = computeCreditShortfall(
          breakdown.unpaidMonthlyCharges,
          creditBalance,
        );  // creditShortfall = 300;

        // enqueueEmail returns null when the unique dedupeKey already exists
        // (another run got there first). That is not an error.
        const created = await enqueueEmail({
          to: member.email,
          subject: `Payment reminder: ৳${breakdown.totalDue.toLocaleString()} due`,
          type: "due_reminder",
          dedupeKey,
          payload: {
            name: member.name,
            totalDue: breakdown.totalDue,
            totalMonthlyDue: breakdown.totalMonthlyDue,
            totalExtraDue: breakdown.totalExtraDue,
            unpaidMonths: breakdown.unpaidMonthlyCharges,
            unpaidCharges: breakdown.unpaidExtraCharges,
            memberId: String(member._id),
            creditBalance,
            creditShortfall,
          },
        });

        if (created) {
          queued++; // email successfully queued
        } else {
          alreadyQueued++;
        }
      } else {
        console.info(
          `[Cron] Reminder email skipped for member ${member._id}: no email address`,
        );
      }
    } catch (error) {
      queueFailed++;

      console.error(
        `[Cron] Failed to queue reminder for member ${member._id}:`,
        error.message,
      );
    }
  }

  console.info(
    `[Cron] Reminders queued: ` +
      `queued=${queued}, ` +
      `alreadyQueued=${alreadyQueued}, ` +
      `skipped(paid)=${skipped}, ` +
      `queueFailed=${queueFailed}`,
  );

  return {
    queued,
    skipped,
    alreadyQueued,
    queueFailed,
  };
};

// ─── Monthly reminder run: once per month ───────────────────────────────────
const reminderRunMarkerId = (monthKey) => `due_reminder_run:${monthKey}`;

// Called by the 09:00 job on the reminder day and on every later day of the
// month. Does the work at most ONCE per month:
//   - reminder day, server up       -> queues the month, writes the marker
//   - server down on reminder day   -> the next day queues it (catch-up)
//   - run crashed / some members failed to queue
//                                    -> no marker; the next day finishes it
//                                       (already-queued members are skipped)
//   - marker exists                  -> nothing (later debts are not reminded
//                                       this month, by design)
export const runMonthlyReminderQueue = async () => {
  const { year, month } = getDhakaDateParts();
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const markerId = reminderRunMarkerId(monthKey);

  if (await Counter.exists({ _id: markerId })) {
    return { alreadyDone: true };
  }

  const result = await queueDueReminders();

  if (result.queueFailed === 0) {
    // seq = number of reminders queued by the run that completed the month.
    await Counter.updateOne(
      { _id: markerId },
      { $setOnInsert: { seq: result.queued } },
      { upsert: true },
    );
  } else {
    console.warn(
      `[Cron] ${result.queueFailed} reminder(s) could not be queued; ` +
        `the run will be completed tomorrow.`,
    );
  }

  return result;
};


// Reminders of an earlier month that were never sent (daily cap, outage) are
// not sent in the new month: their text says "before the end of this month",
// and the new month gets its own reminder. They are kept as "skipped".
const expireLastMonthReminders = async () => {
  const { year, month } = getDhakaDateParts();
  const result = await EmailQueueItem.updateMany(
    {
      type: "due_reminder",
      status: "pending",
      createdAt: { $lt: getStartOfDhakaMonth(year, month) },
    },
    { $set: { status: "skipped", error: "Reminder month ended before sending" } },
  );
  if (result.modifiedCount > 0) {
    console.warn(
      `[EmailQueue] ${result.modifiedCount} reminder(s) from last month were not ` +
        `sent before month-end and are now skipped`,
    );
  }
};

export const runEmailDispatchCycle = async () => {
  if (emailDispatchRunning) {
    return {
      sent: 0,
      failed: 0,
      note: "Previous email dispatch cycle is still running",
    };
  }

  emailDispatchRunning = true;

  try {
    const sentToday = await getSentTodayCount();   // sentToday = 14;

    let totalRemaining = SAFE_DAILY_CAP - sentToday;  // totalRemaining = 90 - 14 = 76;



    if (totalRemaining <= 0) {
      return {
        sent: 0,
        failed: 0,
        note: "Day's safe email budget already used",
      };
    }

    let sent = 0;
    let failed = 0;

    // ------------------------------------------------------------------------
    // 1. PAYMENT CONFIRMATIONS
    // ------------------------------------------------------------------------

    const pendingConfirmations = await EmailQueueItem.find({
      status: "pending",
      type: {
        $in: CONFIRMATION_TYPES,
      },
      ...dueNow(),
    })
      .sort({ createdAt: 1 })
      .limit(totalRemaining)
      .lean();


// pendingConfirmations = [
//   { _id: "E001", type: "payment_confirmation", status: "pending" },
//   { _id: "E002", type: "advance_confirmation", status: "pending" }
// ];
    for (const item of pendingConfirmations) {
      const success = await sendQueueItem(item);

      if (success) {
        sent++;
      } else {
        failed++;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, SEND_GAP_MS);
      });
    }

    // Recalculate from the database rather than relying only on our local
    // counter. This keeps the cap tied to actual successful sends.
    const sentAfterConfirmations = await getSentTodayCount(); 
    // sentAfterConfirmations = 34;

    totalRemaining = SAFE_DAILY_CAP - sentAfterConfirmations;

    // totalRemaining = 90 - 34 = 56;


    if (totalRemaining <= 0) {
      return {
        sent,
        failed,
        note: "No room left for reminders today",
      };
    }

    // ------------------------------------------------------------------------
    // 1b. CREDIT-APPLIED NOTICES (own daily cap, below confirmations)
    // ------------------------------------------------------------------------

    // Quiet hours (Dhaka 21:00–08:00): payment confirmations go out at any
    // hour (the member just paid and is waiting for the receipt), but
    // "action required" credit notices and reminders wait for the morning.
    // Nothing is lost: they stay pending and go out from 08:00. Also keeps
    // the 00:05 billing run from emailing members at midnight.
    if (isQuietHour()) {
      return { sent, failed };
    }

     const creditSentToday =
      (await getSentTodayCountByType("credit_applied")) +
      (await getSentTodayCountByType("credit_shortfall")); 
      //  creditSentToday = 20 + 10 = 30;


    const creditRoom = Math.min(
      CREDIT_APPLIED_DAILY_CAP - creditSentToday,
      totalRemaining,
    );
    
    // creditRoom = Math.min(20, 56);
    // 20

    if (creditRoom > 0) {
      const pendingCreditNotices = await EmailQueueItem.find({
        status: "pending",
        type: { $in: ["credit_shortfall", "credit_applied"] },
        ...dueNow(),
      })
        .sort({ createdAt: 1 })
        .limit(creditRoom)
        .lean();


        
      for (const item of pendingCreditNotices) {
        const success = await sendQueueItem(item);
        if (success === true) sent++;
        else if (success === false) failed++;
        await new Promise((resolve) => setTimeout(resolve, SEND_GAP_MS));
      }

      totalRemaining = SAFE_DAILY_CAP - (await getSentTodayCount());

      if (totalRemaining <= 0) {
        return { sent, failed, note: "No room left for reminders today" };
      }
    }

    // ------------------------------------------------------------------------
    // 2. DUE REMINDERS
    // ------------------------------------------------------------------------

    await expireLastMonthReminders();

    const reminderSentToday = await getSentTodayCountByType("due_reminder");

    const reminderRemaining = REMINDER_DAILY_CAP - reminderSentToday;
// reminderRemaining = 50;
// totalRemaining = 56;

    const reminderRoom = Math.min(reminderRemaining, totalRemaining);

    // reminderRoom = 50

    if (reminderRoom <= 0) {
      return {
        sent,
        failed,
        note: "Reminder daily cap already used",
      };
    }

    const pendingReminders = await EmailQueueItem.find({
      status: "pending",
      type: "due_reminder",
      ...dueNow(),
    })
      .sort({ createdAt: 1 })
      .limit(reminderRoom)
      .lean();

    for (const item of pendingReminders) {
      const success = await sendQueueItem(item);

      if (success === true) {
        sent++;
      } else if (success === false) {
        failed++;
      }

      await new Promise((resolve) => {
        setTimeout(resolve, SEND_GAP_MS);
      });
    }

    return {
      sent,
      failed,
    };


  } finally {
    emailDispatchRunning = false;
  }
};

// ─── Confirmation email safety net (outbox reconciliation) ───────────────────
// approvePayment queues the confirmation AFTER the money transaction commits.
// If the process dies in that gap, or the queue write fails, the payment is
// confirmed but no email would ever be queued. Every 5 minutes we look at
// payments completed in the last 48 h (older than 2 min, so the normal path
// has finished) and queue the missing ones. The unique dedupeKey makes a race
// with the normal path harmless. The rebuilt email is the minimal receipt
// (amount, receipt number, date): the "credit before" figure of the full
// statement cannot be reconstructed later, and a receipt must never guess.
const CONFIRMATION_LOOKBACK_MS = 48 * 60 * 60 * 1000;
const CONFIRMATION_GRACE_MS = 2 * 60 * 1000;

export const ensureConfirmationEmails = async () => {
  const now = Date.now();
  const recent = await Payment.find({
    ...CASH_PAYMENT,
    confirmedAt: {
      $gte: new Date(now - CONFIRMATION_LOOKBACK_MS),
      $lte: new Date(now - CONFIRMATION_GRACE_MS),
    },
  })
    .select("_id member amount receiptNumber paidAt")
    .lean();
  if (recent.length === 0) return { queued: 0 };

  const keys = recent.map((p) => `PAYMENT_CONFIRMED:${p._id}`);
  const existing = await EmailQueueItem.find({ dedupeKey: { $in: keys } })
    .select("dedupeKey")
    .lean();
  const have = new Set(existing.map((e) => e.dedupeKey));
  const missing = recent.filter((p) => !have.has(`PAYMENT_CONFIRMED:${p._id}`));
  if (missing.length === 0) return { queued: 0 };

  const members = await Member.find({ _id: { $in: missing.map((p) => p.member) } })
    .select("_id name email")
    .lean();
  const memberById = new Map(members.map((m) => [String(m._id), m]));

  let queued = 0;
  for (const payment of missing) {
    const member = memberById.get(String(payment.member));
    if (!member?.email) continue;
    const created = await enqueueEmail({
      to: member.email,
      subject: `Payment Confirmed — Receipt ${payment.receiptNumber}`,
      type: "payment_confirmation",
      dedupeKey: `PAYMENT_CONFIRMED:${payment._id}`,
      payload: {
        name: member.name,
        statement: {
          kind: "standard",
          amount: payment.amount,
          receiptNumber: payment.receiptNumber,
          paidAt: payment.paidAt,
        },
      },
    });
    if (created) queued++;
  }
  if (queued > 0) {
    console.warn(`[EmailQueue] Re-queued ${queued} missing payment confirmation email(s)`);
  }
  return { queued };
};

export const recoverStaleProcessingPayments = async () => {
  const cutoff = new Date(Date.now() - STALE_PROCESSING_MINUTES * 60 * 1000);

  // A stale lock goes back to where the claim came from: gateway payments to
  // "verified" (the gateway already confirmed the money), manual ones to
  // "pending" (still awaiting the admin's verification).
  const gatewayResult = await Payment.updateMany(
    { status: "processing", gateway: { $ne: "manual" }, processingAt: { $lt: cutoff } },
    { $set: { status: "verified" }, $unset: { processingAt: "" } },
  );
  const manualResult = await Payment.updateMany(
    { status: "processing", gateway: "manual", processingAt: { $lt: cutoff } },
    { $set: { status: "pending" }, $unset: { processingAt: "" } },
  );

  const released = (gatewayResult.modifiedCount || 0) + (manualResult.modifiedCount || 0);
  if (released > 0) {
    console.warn(
      `[Payments] Released ${released} stale "processing" payment(s) ` +
        "(gateway → verified, manual → pending)",
    );
  }
  return released;
};


// An abandoned online session is closed only after asking SSLCommerz whether
// it was paid (settleOpenSession): paid → "verified" (goes to the admin),
// not paid → "failed" (the member can pay again), no answer → try again on
// the next run. After 24 h without an answer it is closed anyway so a member
// is never locked forever; a late gateway confirmation is still accepted
// later (recordGatewayConfirmation / "Needs attention").
const STALE_SESSION_BATCH = 25; // per 5-minute run; one gateway call each
const FORCE_CLOSE_AFTER_MS = 24 * 60 * 60 * 1000;

export const expireStalePendingPayments = async () => {
  const cutoff = new Date(Date.now() - STALE_PENDING_MINUTES * 60 * 1000);

  // Only GATEWAY sessions. A manual (offline) report stays "pending" until
  // an admin approves or rejects it.
  const stale = await Payment.find({
    status: "pending",
    gateway: { $ne: "manual" },
    createdAt: { $lt: cutoff },
  })
    .sort({ createdAt: 1 })
    .limit(STALE_SESSION_BATCH)
    .select("_id transactionId amount createdAt")
    .lean();

  const counts = { closed: 0, received: 0, waiting: 0, forced: 0 };
  for (const session of stale) {
    const outcome = await settleOpenSession(session, { source: "EXPIRY" });
    if (outcome === "CANCELLED") counts.closed += 1;
    else if (outcome === "PAID") counts.received += 1;
    else if (Date.now() - new Date(session.createdAt).getTime() > FORCE_CLOSE_AFTER_MS) {
      const forced = await Payment.updateOne(
        { _id: session._id, status: "pending" },
        { $set: { status: "failed" } },
      );
      counts.forced += forced.modifiedCount;
      console.warn(`[Payments] Closed ${session.transactionId} after 24 h without a gateway answer`);
    } else counts.waiting += 1;
  }

  if (stale.length > 0) {
    console.info(
      `[Payments] Open online sessions: ${counts.closed} closed (not paid), ${counts.received} received, ` +
        `${counts.waiting} waiting for the gateway, ${counts.forced} closed after 24 h`,
    );
  }
  return counts.closed + counts.forced;
};

// ============================================================================
// CRON REGISTRATION
// ============================================================================

// ─── Monthly billing run ─────────────────────────────────────────────────────
// WHEN (professional billing practice): the month's charges are created right
// after the billing period starts — 00:05 Asia/Dhaka on the 1st. Five minutes
// past midnight keeps clear of the exact boundary and of other midnight jobs.
// Before this change the run was at 09:00, so for nine hours every member saw
// the new month as "nothing due" and could prepay a month that was about to
// be billed.
//
// CATCH-UP: the same check runs every hour at :05 and once at server start.
// A per-month marker (Counter "monthly_charges_run:YYYY-MM", written only
// after a successful run) makes those later runs a single cheap lookup.
// So if the server or MongoDB is down at 00:05 on the 1st, billing happens at
// the first hour it is back, not a day later. The run itself is idempotent
// (unique {member, year, month} + upsert), so two instances during a deploy
// cannot double-bill.
const billingRunMarkerId = (monthKey) => `monthly_charges_run:${monthKey}`;
let billingRunInProgress = false;

export const runBillingCatchUp = async () => {
  if (billingRunInProgress) return { skipped: "already running" };
  billingRunInProgress = true;
  try {
    const { year, month } = getDhakaDateParts();
    const markerId = billingRunMarkerId(toMonthKey({ month, year }));

    if (await Counter.exists({ _id: markerId })) {
      return { alreadyDone: true };
    }

    const result = await runMonthlyChargeJob(month, year);

    await Counter.updateOne(
      { _id: markerId },
      { $setOnInsert: { seq: result.created } },
      { upsert: true },
    );
    return result;
  } finally {
    billingRunInProgress = false;
  }
};

const runBillingCycle = async ({ withCreditSweep }) => {
  try {
    await runBillingCatchUp();
  } catch (error) {
    console.error("[Cron] Monthly charge run failed (retries next hour):", error.message);
  }

  if (!withCreditSweep) return;
  try {
    await runCreditSweep();
  } catch (error) {
    console.error("[Cron] Credit sweep failed:", error.message);
  }
};

const runDailyJobs = () => {
  // Hourly at :05 (Dhaka). 00:05 on the 1st is the real monthly run; every
  // other hour is a one-lookup catch-up. The credit sweep (safety net for a
  // credit application that failed after an approval) runs once a day.
  cron.schedule(
    "5 * * * *",
    () => runBillingCycle({ withCreditSweep: getDhakaHour() === 0 }),
    { timezone: TIMEZONE },
  );

  // Server start: catch up immediately (covers downtime across 00:05).
  runBillingCycle({ withCreditSweep: true });

  // 03:30 (Dhaka) daily: keep the Supabase Free project active (see
  // keepStorageActive). A failure is only logged; Supabase also emails the
  // owners a week before pausing.
  cron.schedule(
    "30 3 * * *",
    async () => {
      try {
        await keepStorageActive();
      } catch (error) {
        console.error("[Cron] Supabase keep-alive failed:", error.message);
      }
    },
    { timezone: TIMEZONE },
  );

  // 09:00 (Dhaka): reminder queue, daytime on purpose. Members who owe on the
  // reminder day (last day − 9) get one reminder; later days only catch up.
  cron.schedule(
    "0 9 * * *",
    async () => {
      const { year, month, day } = getDhakaDateParts();
      const lastDayOfMonth = getLastDayOfMonth(year, month);
      const reminderDay = lastDayOfMonth - 9;

      console.info(
        `[Cron] Daily reminder check — ` +
          `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`,
      );

      // FIX-E06: queue ONCE per month. On later days this is only a catch-up
      // (runMonthlyReminderQueue does nothing once the month is done).
      if (day >= reminderDay) {
        try {
          await runMonthlyReminderQueue();
        } catch (error) {
          console.error("[Cron] Reminder job failed:", error.message);
        }
      }
    },
    {
      timezone: TIMEZONE,
    },
  );

  cron.schedule(
    "*/5 * * * *",
    async () => {
      // ----------------------------------------------------------------------
      // Recover stale payment locks
      // ----------------------------------------------------------------------

      try {
        await recoverStaleProcessingPayments();
      } catch (error) {
        console.error(
          "[Payments] Stale-processing recovery failed:",
          error.message,
        );
      }

      try {
        await expireStalePendingPayments();
      } catch (error) {
        console.error("[Payments] Pending-expiry failed:", error.message);
      }

      try {
        await ensureConfirmationEmails();
      } catch (error) {
        console.error("[EmailQueue] Confirmation safety net failed:", error.message);
      }

      // ----------------------------------------------------------------------
      // Dispatch email queue
      // ----------------------------------------------------------------------

      try {
        const result = await runEmailDispatchCycle();

        if (result.sent > 0 || result.failed > 0 || result.note) {
          console.info(
            `[EmailQueue] Dispatch run: ` +
              `sent=${result.sent}, ` +
              `failed=${result.failed}` +
              (result.note ? ` (${result.note})` : ""),
          );
        }
      } catch (error) {
        console.error("[EmailQueue] Dispatcher failed:", error.message);
      }
    },
    {
      timezone: TIMEZONE,
    },
  );

  // ==========================================================================
  // REGISTRATION LOG
  // ==========================================================================

  console.info("[Cron] Payment jobs + email queue dispatcher registered");
};

export default runDailyJobs;