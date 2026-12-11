// server/services/manualPaymentService.js
//
// Manual (offline) payments: MFS Send Money (bKash, Nagad, Rocket, Upay),
// bank deposit, and cash at the office.
//
// ONE LEDGER: a manual payment is an ordinary Payment document with
// gateway = "manual". It is created "pending" (= awaiting verification) and
// carries the same pendingMonthlyIds / pendingExtraIds / advanceAmount as a
// gateway payment, so on approval the EXISTING approvePayment → allocatePayment
// path does the allocation, receipt, email, notification and audit.
// Nothing here allocates money.
//
// Who may create what (backend-enforced):
//   member → mobile_banking | bank_transfer, own account only
//   admin  → mobile_banking | bank_transfer | cash, for any active member
// The amount is computed by the server from the selection; the member only
// confirms it equals what they sent (no free-typed amounts).

import crypto from "node:crypto";
import Payment from "../models/Payment.js";
import Member from "../models/Member.js";
import Notification from "../models/Notification.js";
import { validatePaymentSelection } from "./paymentValidationService.js";
import { writeAuditLog } from "./auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { httpError } from "../utils/httpError.js";
import { normalizeBdMobile } from "../utils/phoneUtils.js";
import { attachCoverage } from "./paymentService.js";
import { getDhakaDateParts } from "../utils/dateTime.js";
import {
  MFS_PROVIDERS,
  getManualPaymentAccounts,
  normalizeBankName,
} from "../configs/paymentConfig.js";
import {
  PROOF_BUCKET,
  uploadPrivateFile,
  removeFile,
} from "./documentStorageService.js";

export const VERIFY_PAGE_SIZE = 25;
const MEMBER_METHODS = ["mobile_banking", "bank_transfer"];
const ADMIN_METHODS = ["mobile_banking", "bank_transfer", "cash"];
const MAX_RECEIVED_AGE_DAYS = 366;
const OBJECT_ID = /^[a-f\d]{24}$/i;

// ─── input parsing (multipart: every field arrives as a string) ─────────────
// Same style as utils/memberValidation.cleanText: wrong type or too long is
// REFUSED, never silently cut (a cut reference would save the wrong value).

const text = (value, max, message) => {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw httpError(400, message);
  const clean = value.trim().replace(/\s+/g, " ");
  if (clean.length > max) throw httpError(400, message);
  return clean;
};

// "[\"id1\",\"id2\"]" or ["id1"] → ["id1"]; anything else → 400.
const asIdList = (value) => {
  let list = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value || "[]");
    } catch {
      throw httpError(400, "Invalid selection");
    }
  }
  if (list == null) return [];
  if (
    !Array.isArray(list) ||
    list.length > 60 ||
    list.some((id) => typeof id !== "string" || !OBJECT_ID.test(id))
  ) {
    throw httpError(400, "Invalid selection");
  }
  return list;
};

const asWholeTaka = (value, label) => {
  if (value === undefined || value === null || value === "") return 0;
  if (typeof value !== "string" && typeof value !== "number") {
    throw httpError(400, `${label} must be a whole number of taka`);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) {
    throw httpError(400, `${label} must be a whole number of taka`);
  }
  return number;
};

// What the payment covers, as sent by the form (multipart or JSON).
export const parseSelection = (body) => ({
  selectedMonthlyIds: asIdList(body.selectedMonthlyIds),
  selectedExtraIds: asIdList(body.selectedExtraIds),
  advanceAmount: asWholeTaka(body.advanceAmount, "Advance"),
});

export const isObjectIdString = (value) => typeof value === "string" && OBJECT_ID.test(value);

const dhakaDayKey = (date = new Date()) => {
  const { year, month, day } = getDhakaDateParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

// "YYYY-MM-DD" (the day the money moved, Dhaka) → Date at Dhaka midnight.
// A real calendar day only: "2026-02-31" is refused, not rolled to 3 March.
export const parseReceivedDate = (value) => {
  const day = text(value, 10, "Payment date is required (YYYY-MM-DD)");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw httpError(400, "Payment date is required (YYYY-MM-DD)");
  const date = new Date(`${day}T00:00:00+06:00`);
  if (Number.isNaN(date.getTime()) || dhakaDayKey(date) !== day) {
    throw httpError(400, "Invalid payment date");
  }
  if (day > dhakaDayKey()) throw httpError(400, "Payment date cannot be in the future");
  if (Date.now() - date.getTime() > MAX_RECEIVED_AGE_DAYS * 24 * 60 * 60 * 1000) {
    throw httpError(400, "Payment date is more than a year ago. Please contact the office.");
  }
  return date;
};

const MFS_TRX_ID = /^[A-Z0-9]{6,20}$/;
const BANK_REF = /^[A-Z0-9][A-Z0-9\-/ ]{2,39}$/;
const BANK_PAYER = /^[\p{L}\p{N} .,\-/]{2,40}$/u;

// Channel fields, validated per method. Returns ONLY the fields to store
// (whitelist: nothing else from the body reaches the database).
export const parseChannel = (body, { role }) => {
  const method = text(body.method, 30, "Invalid payment method");
  const allowed = role === "admin" ? ADMIN_METHODS : MEMBER_METHODS;
  if (!allowed.includes(method)) {
    throw httpError(
      role === "admin" ? 400 : 403,
      role === "admin"
        ? "Choose mobile banking, bank deposit or cash"
        : "Members can report mobile banking or bank deposit payments. Cash is recorded by the office.",
    );
  }

  const receivedAt = parseReceivedDate(body.receivedAt);
  const accounts = getManualPaymentAccounts();

  if (method === "mobile_banking") {
    const provider = text(body.provider, 20, "Choose bKash, Nagad, Rocket or Upay").toLowerCase();
    if (!MFS_PROVIDERS.includes(provider)) throw httpError(400, "Choose bKash, Nagad, Rocket or Upay");
    // Members can only send to an account the society published.
    if (role !== "admin" && !accounts.mfs.some((a) => a.provider === provider)) {
      throw httpError(400, "The society does not receive payments by this provider");
    }
    // TrxIDs are letters+digits; stored without spaces, upper-case.
    const externalRef = text(body.externalRef, 40, "Transaction ID (TrxID) must be 6–20 letters or digits")
      .replace(/ /g, "")
      .toUpperCase();
    if (!MFS_TRX_ID.test(externalRef)) {
      throw httpError(400, "Transaction ID (TrxID) must be 6–20 letters or digits");
    }
    const payerAccount = normalizeBdMobile(text(body.payerAccount, 20, "Enter a valid Bangladeshi mobile number"));
    if (!payerAccount) throw httpError(400, "Enter the Bangladeshi mobile number you sent the money from");
    return { method, provider, externalRef, payerAccount, receivedAt };
  }

  if (method === "bank_transfer") {
    let provider;
    if (role === "admin") {
      provider = normalizeBankName(text(body.provider, 60, "Bank name is too long"));
      if (provider.length < 2) throw httpError(400, "Enter the bank name");
    } else {
      // A member can only deposit into the society's published account:
      // the bank name comes from config, not from the request.
      if (!accounts.bank) throw httpError(400, "The society does not receive bank deposits");
      provider = normalizeBankName(accounts.bank.bankName);
    }
    const externalRef = text(body.externalRef, 40, "Reference number is too long").toUpperCase();
    if (!BANK_REF.test(externalRef)) {
      throw httpError(400, "Enter the deposit slip / transfer reference number");
    }
    const payerAccount = text(body.payerAccount, 40, "Payer account is too long");
    if (payerAccount && !BANK_PAYER.test(payerAccount)) throw httpError(400, "Invalid payer account");
    return { method, provider, externalRef, ...(payerAccount ? { payerAccount } : {}), receivedAt };
  }

  // cash (admin only): optional receipt-book number, kept as written.
  // Plain text, not unique, no format rule (see Payment.receiptBookNo).
  const receiptBookNo = text(body.receiptBookNo, 30, "Receipt book number is too long (max 30 characters)");
  return { method, provider: "cash", ...(receiptBookNo ? { receiptBookNo } : {}), receivedAt };
};

// One payment in flight per member (the DB index is the real guarantee).
// Checked BEFORE the proof is uploaded, with a message that says what to do.
const assertNothingInFlight = async (memberId, role) => {
  const active = await Payment.findOne({
    member: memberId,
    status: { $in: ["pending", "verified", "processing"] },
  })
    .select("status gateway")
    .lean();
  if (!active) return;

  const who = role === "admin" ? "This member has" : "You have";
  if (active.gateway === "manual") {
    throw httpError(409, `${who} a reported payment that the office has not checked yet. It must be approved or rejected first.`);
  }
  if (active.status === "pending") {
    throw httpError(
      409,
      role === "admin"
        ? "This member has an unfinished online payment. It expires within an hour, or the member can cancel it on their payment page."
        : "You have an unfinished online payment. Cancel it on the payment page first, then report your offline payment.",
    );
  }
  throw httpError(409, `${who} an online payment waiting for admin confirmation. It must be confirmed or rejected first.`);
};

// ─── create (member submission / admin record) ───────────────────────────────

export const createManualPayment = async ({ memberId, actor, body, file }) => {
  const role = actor.role;
  const channel = parseChannel(body, { role });

  const { selectedMonthlyIds, selectedExtraIds, advanceAmount } = parseSelection(body);
  const amountSent = asWholeTaka(body.amountSent, "Amount");

  const member = await Member.findById(memberId).select("_id status membershipNo name").lean();
  if (!member || member.status !== "active") throw httpError(404, "Member not found");
  await assertNothingInFlight(member._id, role);

  // Same rules and prices as online payment (oldest-first, credit first,
  // advance capacity, whole taka). Throws plain Errors with user messages.
  let selection;
  try {
    selection = await validatePaymentSelection({
      memberId: member._id,
      selectedMonthlyIds,
      selectedExtraIds,
      advanceAmount,
    });
  } catch (error) {
    throw httpError(400, error.message);
  }

  if (amountSent !== selection.totalAmount) {
    throw httpError(
      400,
      `The amount sent (৳${amountSent.toLocaleString()}) does not match the selected dues ` +
        `(৳${selection.totalAmount.toLocaleString()}). Select exactly what this payment covers, ` +
        "or contact the office.",
    );
  }

  // Upload the proof first; remove it again if the record is not saved.
  let proofFile;
  if (file) {
    const path = await uploadPrivateFile({
      bucket: PROOF_BUCKET,
      folder: String(member._id),
      file,
    });
    proofFile = {
      path,
      mimeType: file.mimetype,
      size: file.size,
      originalName: String(file.originalname ?? "proof").slice(0, 120),
    };
  }

  const transactionId = `MAN-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

  try {
    const payment = await runInTransactionWithRetry(async (session) => {
      const [created] = await Payment.create(
        [
          {
            member: member._id,
            amount: selection.totalAmount,
            advanceAmount: selection.advanceAmount ?? 0,
            transactionId,
            status: "pending",
            gateway: "manual",
            ...channel,
            ...(proofFile ? { proofFile } : {}),
            recordedBy: actor.clerkUserId,
            recordedByRole: role,
            pendingMonthlyIds: selection.selectedMonthly.map((c) => c._id),
            pendingExtraIds: selection.selectedExtra.map((c) => c._id),
            pendingExtraAmounts: selection.extraChargeAmounts ?? {},
          },
        ],
        { session },
      );

      await writeAuditLog({
        action: role === "admin" ? "PAYMENT_RECORDED" : "PAYMENT_SUBMITTED",
        performedBy: actor.clerkUserId,
        targetId: created._id,
        description:
          `${role === "admin" ? "Admin recorded" : "Member reported"} a ${channel.method.replace("_", " ")} ` +
          `payment of ৳${created.amount} for #${member.membershipNo}` +
          (channel.externalRef ? ` (ref ${channel.externalRef})` : "") +
          (channel.receiptBookNo ? ` (receipt book ${channel.receiptBookNo})` : "") +
          " — awaiting verification",
        after: { status: "pending", amount: created.amount },
        metadata: {
          memberId: String(member._id),
          method: channel.method,
          provider: channel.provider,
          externalRef: channel.externalRef ?? null,
          receiptBookNo: channel.receiptBookNo ?? null,
          receivedAt: channel.receivedAt,
          hasProof: Boolean(proofFile),
          advanceAmount: created.advanceAmount,
        },
        session,
        required: true,
      });

      return created;
    });

    // After commit, best effort: tell the admins a member submission waits.
    if (role !== "admin") {
      try {
        await Notification.create({
          type: "Payment",
          adminOnly: true,
          clerkUserId: null,
          eventKey: `MANUAL_SUBMITTED:${payment._id}`,
          content:
            `#${member.membershipNo} ${member.name} reported a ৳${payment.amount.toLocaleString()} ` +
            `${channel.provider} payment (ref ${channel.externalRef}). Please verify it.`,
        });
      } catch (error) {
        if (error?.code !== 11000) console.error("[ManualPayment] Admin notice failed:", error.message);
      }
    }

    return payment;
  } catch (error) {
    if (proofFile) await removeFile({ bucket: PROOF_BUCKET, path: proofFile.path });
    if (error?.code === 11000) {
      const keys = Object.keys(error.keyPattern ?? {});
      if (keys.includes("externalRef")) {
        throw httpError(409, "This transaction ID has already been reported.");
      }
      throw httpError(
        409,
        "This member already has a payment waiting for verification or confirmation. " +
          "It must be confirmed or rejected first.",
      );
    }
    throw error;
  }
};

// ─── admin: awaiting verification list ───────────────────────────────────────

export const listAwaitingVerification = async ({ page = 1 }) => {
  const filter = { gateway: "manual", status: "pending" };
  const total = await Payment.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / VERIFY_PAGE_SIZE));
  const safePage = Math.min(Math.max(1, page), totalPages);

  const payments = await Payment.find(filter)
    .sort({ createdAt: 1 }) // oldest first: first come, first verified
    .skip((safePage - 1) * VERIFY_PAGE_SIZE)
    .limit(VERIFY_PAGE_SIZE)
    .select(
      "member amount advanceAmount method provider externalRef receiptBookNo payerAccount receivedAt " +
        "proofFile.mimeType proofFile.size recordedByRole createdAt pendingMonthlyIds pendingExtraIds",
    )
    .populate("member", "name membershipNo phone")
    .lean();

  const withCoverage = await attachCoverage(payments);
  return {
    payments: withCoverage.map(({ proofFile, pendingMonthlyIds, pendingExtraIds, ...p }) => ({
      ...p,
      hasProof: Boolean(proofFile?.mimeType),
      proofMimeType: proofFile?.mimeType ?? null,
      monthCount: pendingMonthlyIds?.length ?? 0,
      extraCount: pendingExtraIds?.length ?? 0,
    })),
    page: safePage,
    totalPages,
    total,
    pageSize: VERIFY_PAGE_SIZE,
  };
};

// ─── proof file (admin any; member own) ──────────────────────────────────────

export const getProofForViewer = async ({ paymentId, viewer }) => {
  const payment = await Payment.findById(paymentId)
    .select("member gateway proofFile")
    .lean();
  // Same 404 for "not found" and "not yours": no probing of other ids.
  if (!payment || payment.gateway !== "manual" || !payment.proofFile?.path) {
    throw httpError(404, "Proof not found");
  }
  if (!viewer.isAdmin && String(payment.member) !== String(viewer.memberId)) {
    throw httpError(404, "Proof not found");
  }
  return payment.proofFile;
};
