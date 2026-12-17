// server/models/Notification.js
//
// CHANGE (this pass): optional `eventKey` makes system notifications idempotent.
// Example: "CREDIT_APPLIED:<chargeId>". A cron rerun or retry can never create
// the same message twice. The partial index only covers documents that have a
// string eventKey, so every existing notification is unaffected.

import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      required: true,
      enum: [
        "Member",
        "Notice",
        "FAQ",
        "Gallery",
        "Question",
        "MemberUpdate",
        "Payment",
        "AdminApproved",
        "AdminRejected",
        "ServiceRequest",
      ],
    },
    content: { type: String, required: true },
    clerkUserId: { type: String, default: null }, // null = broadcast
    adminOnly: { type: Boolean, default: true },
    eventKey: { type: String, trim: true },
    // Clerk ids that have read this notification. Works for personal and
    // broadcast notifications. Never sent to clients (select: false).
    readBy: { type: [String], default: undefined, select: false },
  },

  { timestamps: true },
);

// The member bell asks: "my notices OR broadcasts, newest first, 20".
// With {clerkUserId, createdAt} each half of that $or is read already
// sorted, and MongoDB merges the two lists and stops at 20. The old
// single-field clerkUserId index made it load EVERY broadcast (and every
// admin-only notice, which also has clerkUserId null) and sort in memory,
// on every bell refresh by every member. It also serves plain clerkUserId
// lookups, so it replaces the old index (drop "clerkUserId_1" in prod).
notificationSchema.index({ clerkUserId: 1, createdAt: -1 });

// Retention: notifications are short-lived messages ("your payment was
// approved", "new notice"), not records. MongoDB deletes each one 180 days
// after it was created. Nothing is lost: payments, receipts, charges,
// notices and audit logs are separate collections and are kept for good.
// (Same 180 days as the email queue.)
notificationSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: 180 * 24 * 60 * 60 },
);

notificationSchema.index(
  { eventKey: 1 },
  { unique: true, partialFilterExpression: { eventKey: { $type: "string" } } },
);

export default mongoose.model("Notification", notificationSchema);
