// server/models/EmailQueueItem.js
//
// One shared waiting line for every non-instant email: payment
// confirmations, credit-applied notices and due reminders. They share one
// daily safe-sending budget (see paymentJobs.js dispatcher).
//
// CHANGE (this pass): added "credit_applied" (monthly fee paid from credit).

import mongoose from "mongoose";

const emailQueueItemSchema = new mongoose.Schema(
  {
    to: { type: String, required: true },
    subject: { type: String, required: true },
    type: {
      type: String,
      enum: [
        "due_reminder",
        "payment_confirmation",
        "advance_confirmation", // legacy: now rendered by the same statement email
        "credit_applied",
        "credit_shortfall",
      ],
      required: true,
    },
    // Everything needed to rebuild the email at send time, without
    // re-querying data that may have changed since it was queued.
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ["pending", "sent", "failed", "skipped"],
      default: "pending",
      index: true,
    },
    sentAt: { type: Date },
    error: { type: String },
    retryCount: { type: Number, default: 0 },
    // First failed send attempt. Transient errors are retried for ~23 h from
    // here (Resend keeps an idempotency key for 24 h from the first request).
    firstAttemptAt: { type: Date },
    // Earliest time the dispatcher may try this item again (backoff after a
    // failed attempt). Missing = due now.
    nextAttemptAt: { type: Date },
        // Optional idempotency key: one email per business event, independent of
    // whether the in-app notification already exists.
    dedupeKey:  { type: String, trim: true },
  },
  { timestamps: true },
);

emailQueueItemSchema.index({ status: 1, createdAt: 1 });
emailQueueItemSchema.index({ type: 1, status: 1 });
emailQueueItemSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: "string" } } },
);

// Retention: delivered and skipped emails are removed after 180 days. They
// hold personal data (name, email, amounts) and are only needed for the daily
// caps (today) and dedupe of recent events. Failed and pending items are kept.
// The receipt itself stays forever in Payment / PaymentAllocation.
emailQueueItemSchema.index(
  { updatedAt: 1 },
  {
    name: "retention_sent_skipped_180d",
    expireAfterSeconds: 180 * 24 * 60 * 60,
    partialFilterExpression: { status: { $in: ["sent", "skipped"] } },
  },
);

export default mongoose.model("EmailQueueItem", emailQueueItemSchema);
