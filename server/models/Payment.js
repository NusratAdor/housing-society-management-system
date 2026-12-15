// server/models/Payment.js
//
// One record per actual money transfer from member to society.
// Represents raw money received — it records THAT money was received
// and HOW MUCH, but not WHAT it was for.
// What the money covers is recorded in PaymentAllocation.
//
// This separation is the foundation of double-entry accounting:
//   Payment     = money received (credit side)
//   Allocation  = charge cleared (debit side reconciled)
//
// CHANGE (this pass) — two-step confirmation:
//   Gateway confirmation ("verified") and dues being marked Paid
//   ("completed") are now two distinct events, not one. This is a
//   deliberate reconciliation control: an admin must explicitly confirm
//   a gateway-verified payment before it affects a member's dues or
//   triggers a notification/email. See paymentController.paymentCallback
//   (sets "verified") and adminPaymentController.approvePayment (sets
//   "completed" and performs the actual allocation).
//
//   pendingMonthlyIds / pendingExtraIds / pendingExtraAmounts capture the
//   exact charge selection confirmed by the gateway at IPN time, so
//   approvePayment can later replay it into allocatePayment() without
//   any re-derivation or ambiguity about what was actually paid for.

import mongoose from "mongoose";
import { wholeTakaValidator } from "../utils/money.js";

const paymentSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      required: true,
    },

    // Total amount received from the gateway — verified by SSLCommerz
    amount: {
      type: Number,
      required: true,
      min: [1, "Payment amount must be at least 1 BDT"],
      validate: wholeTakaValidator,
    },

    // Unique transaction ID — from SSLCommerz for gateway payments,
    // manually generated for admin-approved payments
    transactionId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    // "pending"    → initiated, awaiting gateway confirmation
    // "verified"   → gateway confirmed money was received — awaiting
    //                admin confirmation
    // "processing" → an admin has claimed this payment for confirmation;
    //                a real, exclusive lock (see approvePayment) —
    //                prevents two concurrent confirm clicks from both
    //                proceeding to allocation
    // "completed"  → admin confirmed. Dues marked Paid, receipt issued.
    // "failed"     → gateway reported failure
    // "rejected"   → admin manually rejected (from "pending" or "verified")
    status: {
      type: String,
      enum: [
        "pending",
        "verified",
        "processing",
        "completed",
        "failed",
        "rejected",
      ],
      default: "pending",
    },

    // Payment method used
    gateway: {
      type: String,
      enum: ["sslcommerz", "manual"],
      default: "sslcommerz",
    },

    // SSLCommerz validation ID — used to verify payment authenticity
    // by calling SSLCommerz's validation API in the IPN callback.
    // Without verifying this, any attacker who knows your callback URL
    // can fake a successful payment.
    gatewayValidationId: {
      type: String,
    },

    // Human-readable receipt number generated once payment is CONFIRMED
    // by an admin (status → "completed").
    // Format: RCP-YYYY-NNNNNN (e.g. RCP-2025-000123)
    // Unique, sparse — null until confirmed.
    receiptNumber: {
      type: String,
      unique: true,
      sparse: true,
    },

    paidAt: {
      type: Date,
    },

    // Set when the gateway confirms the payment (status → "verified")
    verifiedAt: {
      type: Date,
    },

    // The charge selection confirmed by the gateway at IPN time.
    // Stored here (not re-derived) so admin confirmation allocates
    // exactly what was actually paid for.
    pendingMonthlyIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MonthlyCharge",
      },
    ],
    pendingExtraIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "ExtraCharge",
      },
    ],
    pendingExtraAmounts: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    // Clerk userId of the admin who confirmed this payment (status → "completed")
    confirmedBy: {
      type: String,
    },
    confirmedAt: {
      type: Date,
    },

    // For rejected payments
    rejectedAt: {
      type: Date,
    },

    rejectedReason: {
      type: String,
      default: "",
      trim: true,
    },

    // Clerk userId of admin who rejected (if applicable)
    rejectedBy: {
      type: String,
    },

    // The portion of `amount` that is banked as credit for future dues,
    // rather than tied to a specific selected charge. 0 for an ordinary
    // payment. A single payment can be PARTLY charges and PARTLY credit —
    // e.g. clearing this month's due while also prepaying two months ahead
    // — which is why this is a portion of the total, not an all-or-nothing
    // flag on the whole payment.
    advanceAmount: {
      type: Number,
      default: 0,
      min: [0, "Advance amount cannot be negative"],
      validate: [
        wholeTakaValidator,
        {
          validator: function (value) {
            // 'this' is the document being validated — amount must already
            // be set (it always is, both are set together at creation).
            return value <= this.amount;
          },
          message: "Advance amount cannot exceed the total payment amount",
        },
      ],
    },

    processingAt: {
      type: Date,
    },

    // ── Channel details (same ledger for every channel) ────────────────────
    // `gateway` above is the SOURCE: "sslcommerz" (verified by the gateway's
    // validation API) or "manual" (verified by an admin against the
    // society's own statement / cash book).
    method: {
      type: String,
      enum: ["mobile_banking", "card", "internet_banking", "bank_transfer", "cash"],
    },
    // bkash | nagad | rocket | upay | visa | mastercard | amex | bank name …
    provider: { type: String, trim: true, lowercase: true, maxlength: 60 },
    // MFS TrxID / bank reference / SSLCommerz bank_tran_id. UNIQUE per channel
    // (index below): one real money reference can be recorded only once.
    externalRef: { type: String, trim: true, maxlength: 80 },
    // Cash only: the office's own receipt-book number, free text, optional.
    // Deliberately NOT unique — how the office numbers its books is unknown
    // (books may restart each year), so it is a note for people, not a key.
    receiptBookNo: { type: String, trim: true, maxlength: 30 },
    // Sender MFS number or account hint (manual only).
    payerAccount: { type: String, trim: true, maxlength: 40 },
    // When the money actually moved (may differ from when it was entered).
    receivedAt: { type: Date },
    // Optional screenshot/slip in the PRIVATE "payment-proofs" bucket.
    proofFile: {
      path: { type: String },
      mimeType: { type: String },
      size: { type: Number },
      originalName: { type: String, maxlength: 120 },
    },
    // Maker: Clerk user id of whoever submitted/recorded it.
    recordedBy: { type: String },
    recordedByRole: { type: String, enum: ["member", "admin", "system"] },
    // Gateway only: raw card_type for reconciliation, and SSLCommerz
    // risk_level (1 = risky: admin must check before confirming).
    gatewayCardType: { type: String, maxlength: 80 },
    riskLevel: { type: Number },

    // Credit carried over from the office records at registration (the
    // seat's openingCredit). Counts as credit, never as cash received:
    // cash reports and totals use CASH_PAYMENT (utils/paymentFilters.js).
    // No receipt. At most one per member (transactionId "OPENING-<memberId>").
    isOpeningCredit: { type: Boolean },
  },
  {
    timestamps: true,
  },
);

// Common query: all payments for a member by status
paymentSchema.index({ member: 1, status: 1 });

// Admin queues — pending gateway sessions, and verified-awaiting-confirmation
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ status: 1, verifiedAt: -1 });
paymentSchema.index({ member: 1, advanceAmount: 1, status: 1 });

paymentSchema.index(
  { member: 1 },
  {
    unique: true,
    name: "one_active_payment_per_member",
    partialFilterExpression: {
      status: {
        $in: ["pending", "verified", "processing"],
      },
    },
  },
);

// One money reference is recorded once per channel: the same bKash TrxID can't
// be reported twice (typo, double submit, two members). A rejected or failed
// record frees the reference, so a corrected resubmission works.
paymentSchema.index(
  { gateway: 1, provider: 1, externalRef: 1 },
  {
    unique: true,
    name: "unique_external_reference",
    partialFilterExpression: {
      externalRef: { $type: "string" },
      status: { $in: ["pending", "verified", "processing", "completed"] },
    },
  },
);

// Admin "awaiting verification" list (manual, pending, oldest first).
paymentSchema.index({ gateway: 1, status: 1, createdAt: 1 });

export default mongoose.model("Payment", paymentSchema);
