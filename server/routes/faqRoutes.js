// server/routes/faqRoutes.js
//
// Route map:
//
// PUBLIC (no auth):
//   GET    /api/faqs/public          → getPublicFAQs   (home page)
//
// MEMBER (protect + requireActiveMember):
//   GET    /api/faqs/me              → getMemberFAQs   (their answered FAQs)
//   GET    /api/faqs/pending/me      → getMemberPending (their pending, persists refresh)
//   POST   /api/faqs/pending         → submitPending
//   DELETE /api/faqs/pending/me/:id  → deleteMemberPending (member withdraws)
//   DELETE /api/faqs/member/:id      → deleteMemberFAQ  (soft-delete from member view)
//
// ADMIN + CONTENT MANAGER (protect + canManageContent):
//   GET    /api/faqs/                → getFAQs         (all non-admin-deleted)
//   GET    /api/faqs/pending         → getPending      (all active pending)
//   POST   /api/faqs/                → answerFAQ
//   PUT    /api/faqs/:id             → updateFAQ
//   DELETE /api/faqs/:id             → deleteFAQ       (admin soft-delete)
//   DELETE /api/faqs/pending/:id     → deletePending   (admin hard-delete pending)
//   PATCH  /api/faqs/:id/toggle-public → togglePublic
//
// Audit fix (2026-12-04): member routes now also require an ACTIVE member.
// `protect` alone let a removed member (or a staff account) post questions.
//
// NOTE on route ordering:
//   Specific paths (/public, /me, /pending/me, /pending) MUST be declared
//   before parameterised paths (/:id) otherwise Express matches /:id first
//   and "public", "me", "pending" become the id parameter.

import express from "express";
import { protect }  from "../middleware/authMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";
import { requireActiveMember } from "../middleware/memberStatusMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import {
  getPublicFAQs,
  getMemberFAQs,
  getMemberPending,
  submitPending,
  deleteMemberPending,
  deleteMemberFAQ,
  getFAQs,
  getPending,
  answerFAQ,
  updateFAQ,
  deleteFAQ,
  deletePending,
  togglePublic,
} from "../controllers/faqController.js";

const router = express.Router();
const activeMember = [protect, requireActiveMember];

// ── Public ────────────────────────────────────────────────────────────────────
router.get("/public", getPublicFAQs);

// ── Member ────────────────────────────────────────────────────────────────────
router.get(    "/me",               ...activeMember, getMemberFAQs);
router.get(    "/pending/me",       ...activeMember, getMemberPending);
router.post(   "/pending",          ...activeMember, submitPending);
router.delete( "/pending/me/:id",   ...activeMember, validateObjectId(), deleteMemberPending);
router.delete( "/member/:id",       ...activeMember, validateObjectId(), deleteMemberFAQ);

// ── Admin + Content Manager — guard applied once, routes below inherit it ────
// canManageContent (same as notices/gallery): isAdmin only accepts a Member,
// so every Content Manager request got 403. Super Admin stays excluded.
router.use(protect, canManageContent);
router.get(    "/",                 getFAQs);
router.get(    "/pending",          getPending);
router.post(   "/",                 answerFAQ);
router.put(    "/:id",              validateObjectId(), updateFAQ);
router.delete( "/:id",              validateObjectId(), deleteFAQ);
router.delete( "/pending/:id",      validateObjectId(), deletePending);
router.patch(  "/:id/toggle-public", validateObjectId(), togglePublic);

export default router;
