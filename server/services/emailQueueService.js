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
import { getStartOfDhakaDay } from "../utils/dateTime.js";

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


// Counts all emails marked "sent" since midnight in Asia/Dhaka time
// (e.g., 2026-11-30T18:00:00.000Z for 2026-12-01 Dhaka day).
export const getSentTodayCount = async () => {
  const startOfToday = getStartOfDhakaDay();

  return EmailQueueItem.countDocuments({
    status: "sent",
    sentAt: { $gte: startOfToday },
  });
};

// startOfToday = 2026-11-30T18:00:00.000Z

// Query filter: { status: "sent", sentAt: { $gte: 2026-11-30T18:00:00.000Z } }

// Return value: 14 (number)

// Counts emails of a specific `type` (e.g., "payment_confirmation" or "reminder")
// marked "sent" since the start of the current Dhaka day.

export const getSentTodayCountByType = async (type) => {
  const startOfToday = getStartOfDhakaDay();

  return EmailQueueItem.countDocuments({
    status: "sent",
    type,
    sentAt: { $gte: startOfToday },
  });
};

// (type = "payment_confirmation"):

// startOfToday = 2026-11-30T18:00:00.000Z

// Query filter: { status: "sent", type: "payment_confirmation", sentAt: { $gte: 2026-11-30T18:00:00.000Z } }

// Return value: 6 (number)