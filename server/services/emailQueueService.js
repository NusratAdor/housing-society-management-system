// server/services/emailQueueService.js
//
// Confirmations, advance confirmations, and reminders all share one
// total daily safety budget, but are not treated equally: confirmations
// (both kinds) are time-sensitive — a member is waiting on their
// receipt — and are always dispatched first, with no fixed ceiling of
// their own. Reminders always run second and are capped at
// REMINDER_DAILY_CAP regardless of how much room is left, so a quiet
// confirmation day never lets reminder volume balloon past the
// intended limit. See paymentJobs.js for the dispatcher that uses this.

import EmailQueueItem from "../models/EmailQueueItem.js";
// Resend counts its daily quota per UTC calendar day (00:00-24:00 UTC, which
// is 06:00-06:00 in Dhaka), not per Dhaka day. Our daily caps must count the
// same day, or right after Dhaka midnight we think the budget is fresh while
// Resend still counts the old day, and every send fails with 429 until 06:00.
//   Dhaka 5 Dec 01:00 = UTC 4 Dec 19:00 -> start = 2026-12-04T00:00:00Z
const getStartOfResendDay = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

// Inserts an email queue record. Returns null if an identical dedupeKey already
// exists (E11000); rethrows all other database or validation errors.
export const enqueueEmail = async ({ to, subject, type, payload, dedupeKey }) => {

//   {
//   to: "nusrat.4b@example.com",
//   subject: "Payment Confirmed — Receipt RCP-2026-0091",
//   type: "payment_confirmation",
//   payload: {
//     name: "Nusrat Jahan",
//     statement: {
//       kind: "standard",
//       amount: 4500,
//       receiptNumber: "RCP-2026-0091",
//       creditBalance: 1500,
//       totalDue: 0
//     }
//   },
//   dedupeKey: "EMAIL:PAYMENT_CONFIRMED:pay_77812"
// }

  try {
    return await EmailQueueItem.create({
      to, subject, type, payload,
      // Only attach dedupeKey when provided so unique sparse indexes do not collide on null/undefined.
      ...(dedupeKey ? { dedupeKey } : {}),
    });

//     {
//   _id: "eq_90412",
//   to: "nusrat.4b@example.com",
//   subject: "Payment Confirmed — Receipt RCP-2026-0091",
//   type: "payment_confirmation",
//   payload: { ... },
//   dedupeKey: "EMAIL:PAYMENT_CONFIRMED:pay_77812",
//   status: "pending",
//   sentAt: null,
//   createdAt: "2026-12-01T01:10:00.000Z"
// }


  } catch (error) {
    // The same business event is already queued/sent: not an error.
    if (error?.code === 11000 && dedupeKey) return null;
    throw error;
  }
};


// Counts all emails marked "sent" in the current Resend (UTC) day.
export const getSentTodayCount = async () => {
  const startOfToday = getStartOfResendDay();

  return EmailQueueItem.countDocuments({
    status: "sent",
    sentAt: { $gte: startOfToday },
  });
};

// startOfToday = 2026-12-01T00:00:00.000Z

// Query filter: { status: "sent", sentAt: { $gte: 2026-12-01T00:00:00.000Z } }

// Return value: 14 (number)

// Counts emails of a specific `type` (e.g., "payment_confirmation" or "reminder")
// marked "sent" in the current Resend (UTC) day.

export const getSentTodayCountByType = async (type) => {
  const startOfToday = getStartOfResendDay();

  return EmailQueueItem.countDocuments({
    status: "sent",
    type,
    sentAt: { $gte: startOfToday },
  });
};

// (type = "payment_confirmation"):

// startOfToday = 2026-12-01T00:00:00.000Z

// Query filter: { status: "sent", type: "payment_confirmation", sentAt: { $gte: 2026-12-01T00:00:00.000Z } }

// Return value: 6 (number)