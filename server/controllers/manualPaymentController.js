// server/controllers/manualPaymentController.js
//
// Thin HTTP layer for manual payments; rules live in manualPaymentService.
// Approve / reject reuse adminPaymentController (one accounting path).
import { httpError } from "../utils/httpError.js";
import {
  createManualPayment,
  parseSelection,
  isObjectIdString,
  listAwaitingVerification,
  getProofForViewer,
} from "../services/manualPaymentService.js";
import { validatePaymentSelection } from "../services/paymentValidationService.js";
import { getMemberFullDashboardData } from "../services/dashboardService.js";
import { downloadFile, PROOF_BUCKET } from "../services/documentStorageService.js";
import Member from "../models/Member.js";
import { getManualPaymentAccounts } from "../configs/paymentConfig.js";

const created = (res, payment) =>
  res.status(201).json({
    success: true,
    message: "Payment recorded. It will count after an admin verifies it.",
    payment: {
      _id: payment._id,
      amount: payment.amount,
      status: payment.status,
      method: payment.method,
      provider: payment.provider,
      externalRef: payment.externalRef ?? null,
      receiptBookNo: payment.receiptBookNo ?? null,
      receivedAt: payment.receivedAt,
      createdAt: payment.createdAt,
    },
  });

// POST /api/payments/manual — member reports an MFS / bank payment (own account).
export const submitManualPayment = async (req, res, next) => {
  try {
    const payment = await createManualPayment({
      memberId: req.member._id,
      actor: { clerkUserId: req.clerkUserId, role: "member" },
      body: req.body ?? {},
      file: req.file ?? null,
    });
    return created(res, payment);
  } catch (error) {
    return next(error);
  }
};

// POST /api/payments/manual/record — admin records cash / bank / MFS for a member.
export const recordManualPayment = async (req, res, next) => {
  try {
    const memberId = req.body?.memberId;
    if (!isObjectIdString(memberId)) throw httpError(400, "Choose a member");
    const payment = await createManualPayment({
      memberId,
      actor: { clerkUserId: req.clerkUserId, role: "admin" },
      body: req.body ?? {},
      file: req.file ?? null,
    });
    return created(res, payment);
  } catch (error) {
    return next(error);
  }
};

// GET /api/payments/manual/member/:memberId/breakdown — admin sees what the
// member owes (same data as the member's own payment page).
export const getMemberBreakdownForAdmin = async (req, res, next) => {
  try {
    const member = await Member.findById(req.params.memberId).select("_id status name membershipNo").lean();
    if (!member || member.status !== "active") throw httpError(404, "Member not found");
    const breakdown = await getMemberFullDashboardData(member._id);
    return res.status(200).json({ success: true, member, breakdown });
  } catch (error) {
    return next(error);
  }
};

// POST /api/payments/manual/preview — admin: what a selection would clear.
export const previewManualPayment = async (req, res, next) => {
  try {
    const body = req.body ?? {};
    if (!isObjectIdString(body.memberId)) throw httpError(400, "Choose a member");
    const member = await Member.findById(body.memberId).select("_id status").lean();
    if (!member || member.status !== "active") throw httpError(404, "Member not found");
    const selection = parseSelection(body);
    let result;
    try {
      result = await validatePaymentSelection({ memberId: member._id, ...selection });
    } catch (error) {
      throw httpError(400, error.message);
    }
    return res.status(200).json({
      success: true,
      totalAmount: result.totalAmount,
      advanceAmount: result.advanceAmount ?? 0,
      months: result.selectedMonthly.map((c) => ({ month: c.month, year: c.year, amount: c.amount })),
      extras: result.selectedExtra.map((c) => ({
        label: c.label,
        amount: result.extraChargeAmounts?.[String(c._id)] ?? c.amount,
      })),
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/payments/manual/pending?page=N — admin verify list (25 / page).
export const getAwaitingVerification = async (req, res, next) => {
  try {
    const page = Number.parseInt(req.query.page, 10);
    const result = await listAwaitingVerification({ page: Number.isSafeInteger(page) ? page : 1 });
    // The society's receiving accounts, for the checker's statement lookup.
    return res.status(200).json({ success: true, ...result, accounts: getManualPaymentAccounts() });
  } catch (error) {
    return next(error);
  }
};

const streamProof = async (res, proofFile) => {
  const buffer = await downloadFile({ bucket: PROOF_BUCKET, path: proofFile.path });
  const ext = proofFile.mimeType === "application/pdf" ? "pdf" : proofFile.mimeType.split("/")[1];
  res.set({
    "Content-Type": proofFile.mimeType,
    "Content-Disposition": `inline; filename="payment-proof.${ext}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
  });
  return res.status(200).send(buffer);
};

// GET /api/payments/manual/:id/proof — admin (any) ; /me/manual/:id/proof — member (own).
export const getProofAsAdmin = async (req, res, next) => {
  try {
    const proof = await getProofForViewer({ paymentId: req.params.id, viewer: { isAdmin: true } });
    return await streamProof(res, proof);
  } catch (error) {
    return next(error);
  }
};

export const getOwnProof = async (req, res, next) => {
  try {
    const proof = await getProofForViewer({
      paymentId: req.params.id,
      viewer: { isAdmin: false, memberId: req.member._id },
    });
    return await streamProof(res, proof);
  } catch (error) {
    return next(error);
  }
};
