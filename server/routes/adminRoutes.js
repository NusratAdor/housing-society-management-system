// server/routes/adminRoutes.js
// CHANGE: added member seat routes

import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { isAdmin } from "../middleware/adminMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";

import {
  getAllMembers,
  updateMemberProfile,
  deleteMember,
  approveAdmin,
  rejectAdminRequest,
  demoteMember,
} from "../controllers/adminController.js";

import { triggerMonthlyDue } from "../controllers/adminPaymentController.js";

import {
  getDashboardMetrics,
  getCollectionTrend,
  getOutstandingMembers,
  getChargeAnalytics,
  getRecentPaymentsHandler,
  getFullAdminDashboard,
  getMemberDueStatus,
  getAttentionCounts,
} from "../controllers/adminDashboardController.js";

import { getAuditLogHandler } from "../controllers/auditController.js";
import {
  adminListMemberDocuments,
  adminDownloadMemberDocument,
} from "../controllers/memberDocumentController.js";

// NEW — member seat management
import memberSeatRoutes from "./memberSeatRoutes.js";

import { validateObjectId } from "../middleware/validateObjectId.js";

import { getServiceRequests, markRequestDone, updateGuestHouseRate } from "../controllers/serviceRequestController.js";


const router = express.Router();

// ── Member seats: Admin or Content Manager ───────────────────────────────────
// Mounted BEFORE the admin-only guard below, with its own guard.
router.use("/seats", protect, canManageContent, memberSeatRoutes);

// Everything below: Admin only.
router.use(protect, isAdmin);

// ── Member management ─────────────────────────────────────────────────────────
router.get("/members", getAllMembers);
router.put("/members/:id", validateObjectId(), updateMemberProfile);
router.delete("/members/:id", validateObjectId(), deleteMember);
router.put("/members/:id/approve", validateObjectId(), approveAdmin);
router.put("/members/:id/reject-admin-request", validateObjectId(), rejectAdminRequest);
router.patch("/members/:id/demote", validateObjectId(), demoteMember);
// Member documents (read-only for admins)
router.get("/members/:memberId/documents", validateObjectId("memberId"), adminListMemberDocuments);
router.get(
  "/members/:memberId/documents/:documentId/file",
  validateObjectId("memberId", "documentId"),
  adminDownloadMemberDocument,
);
// ── Payment management ────────────────────────────────────────────────────────
router.post("/trigger-monthly-due", triggerMonthlyDue);

// ── Dashboard ─────────────────────────────────────────────────────────────────
router.get("/dashboard", getFullAdminDashboard);
router.get("/attention", getAttentionCounts);
router.get("/dashboard/metrics", getDashboardMetrics);
router.get("/dashboard/trend", getCollectionTrend);
router.get("/dashboard/outstanding", getOutstandingMembers);
router.get("/dashboard/charge-analytics", getChargeAnalytics);
router.get("/dashboard/recent-payments", getRecentPaymentsHandler);
router.get("/dashboard/member-due-status", getMemberDueStatus);


router.get("/service-requests", getServiceRequests);
router.patch("/service-requests/:id/done", validateObjectId(), markRequestDone);
router.put("/service-rates/guest-house", updateGuestHouseRate);

router.get("/audit-log", getAuditLogHandler);

export default router;
