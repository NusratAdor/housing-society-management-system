// server/routes/paymentRoutes.js

import express     from "express";
import rateLimit   from "express-rate-limit";
import { protect } from "../middleware/authMiddleware.js";
import { isAdmin } from "../middleware/adminMiddleware.js";
import { requireActiveMember } from "../middleware/memberStatusMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import {
  getDueBreakdown,
  getMemberPayments,
  getMemberHistory,
  getPaymentAllocations,
  createPaymentSession,
  cancelOwnPendingSession,
  paymentCallback,
} from "../controllers/paymentController.js";

import {
  getPendingPayments,
  getVerifiedPayments,
  getPaymentsToReconcile,
  moveToVerified,
  approvePayment,
  rejectPayment,
} from "../controllers/adminPaymentController.js";
import {
  submitManualPayment,
  recordManualPayment,
  getMemberBreakdownForAdmin,
  previewManualPayment,
  getAwaitingVerification,
  getProofAsAdmin,
  getOwnProof,
} from "../controllers/manualPaymentController.js";
import { uploadProof, setDetectedProofType } from "../middleware/proofUploadMiddleware.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";

const router = express.Router();

// Starting a gateway session is the expensive, abusable action.
const createPaymentLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many payment attempts. Please wait a few minutes.",
  },
});

// ── PUBLIC — IPN callback from SSLCommerz ─────────────────────────────────────
// Manual payment reports: 5 per hour per signed-in member (typos included).
const manualSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `manual:${req.clerkUserId}`,
  // Only saved reports count: a typo the server refused does not use up
  // the member's attempts (the global per-user limiter still applies).
  skipFailedRequests: true,
  message: {
    success: false,
    message: "Too many payment reports. Please try again in an hour or contact the office.",
  },
});

router.post("/callback", paymentCallback);

// ── MEMBER — active members only ─────────────────────────────────────────────
router.get("/me/breakdown",    protect, requireActiveMember, getDueBreakdown);
router.get("/me/history",      protect, requireActiveMember, getMemberHistory);
router.get("/me",              protect, requireActiveMember, getMemberPayments);
router.post("/create",         protect, requireActiveMember, createPaymentLimiter, createPaymentSession);
router.post("/me/sessions/:id/cancel", protect, requireActiveMember, validateObjectId(), cancelOwnPendingSession);
router.get("/:id/allocations", protect, requireActiveMember, validateObjectId(), getPaymentAllocations);

// ── ADMIN — deliberately unrestricted by requireActiveMember: an admin
// must still be able to confirm/reject a payment that was made before
// a member was removed, to keep the financial record accurate ────────
// ── Manual payments (member) ──
router.post("/manual", protect, requireActiveMember, manualSubmitLimiter,
  uploadProof, verifyUploadedFiles, setDetectedProofType, submitManualPayment);
router.get("/me/manual/:id/proof", protect, requireActiveMember, validateObjectId(), getOwnProof);

// ── Manual payments (admin) ── (static paths before "/:id/..." routes)
router.get("/manual/pending", protect, isAdmin, getAwaitingVerification);
router.post("/manual/record", protect, isAdmin,
  uploadProof, verifyUploadedFiles, setDetectedProofType, recordManualPayment);
router.post("/manual/preview", protect, isAdmin, previewManualPayment);
router.get("/manual/member/:memberId/breakdown", protect, isAdmin,
  validateObjectId("memberId"), getMemberBreakdownForAdmin);
router.get("/manual/:id/proof", protect, isAdmin, validateObjectId(), getProofAsAdmin);

router.get("/pending",      protect, isAdmin, getPendingPayments);
router.get("/verified",     protect, isAdmin, getVerifiedPayments);
router.get("/reconcile",    protect, isAdmin, getPaymentsToReconcile);
router.put("/:id/reconcile", protect, isAdmin, validateObjectId(), moveToVerified);
router.put("/:id/confirm",  protect, isAdmin, validateObjectId(), approvePayment);
router.put("/:id/reject",   protect, isAdmin, validateObjectId(), rejectPayment);

export default router;