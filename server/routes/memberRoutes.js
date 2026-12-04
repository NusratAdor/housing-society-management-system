// routes/memberRoutes.js
import express from "express";
import rateLimit from "express-rate-limit";
import { protect } from "../middleware/authMiddleware.js";
import { requireActiveMember } from "../middleware/memberStatusMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import pdfUpload from "../middleware/pdfUploadMiddleware.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";
import {
  createMemberProfile,
  getMemberProfile,
  requestAdmin,
  getMemberSeat,
  updateOwnProfile,
} from "../controllers/memberController.js";
import {
  listMyDocuments,
  uploadMyDocument,
  downloadMyDocument,
  deleteMyDocument,
} from "../controllers/memberDocumentController.js";

const router = express.Router();

// Registration is the only place a membershipNo + phone guess can be tried.
// Per signed-in user; only FAILED attempts count, so a real registration
// never uses up the allowance.
const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.clerkUserId,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many registration attempts. Please try again later.",
  },
});

// Unguarded by requireActiveMember, deliberately:
//   - POST / has its own removed-member check inside createMemberProfile
//   - GET /me must stay reachable so the frontend can show a "removed" message
router.post("/", protect, registrationLimiter, createMemberProfile);
router.get("/me", protect, getMemberProfile);

// Self-service actions — active members only
router.patch("/me", protect, requireActiveMember, updateOwnProfile);
router.post("/request-admin", protect, requireActiveMember, requestAdmin);
router.get("/seat", protect, requireActiveMember, getMemberSeat);

// Optional documents (PDF), own documents only — active members only
const activeMember = [protect, requireActiveMember];
router.get("/me/documents", ...activeMember, listMyDocuments);
router.post("/me/documents", ...activeMember, pdfUpload.single("file"), verifyUploadedFiles, uploadMyDocument);
router.get("/me/documents/:id/file", ...activeMember, validateObjectId(), downloadMyDocument);
router.delete("/me/documents/:id", ...activeMember, validateObjectId(), deleteMyDocument);

export default router;