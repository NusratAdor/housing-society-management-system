// routes/committeeRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";
import upload from "../middleware/imageUploadMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";
import {
  getCommitteeMembers,
  getCommitteeMemberById,
  createCommitteeMember,
  updateCommitteeMember,
  deleteCommitteeMember,
} from "../controllers/committeeController.js";

const router = express.Router();

// Public — supports ?category=chairman etc.
router.get("/", getCommitteeMembers);
router.get("/:id", validateObjectId(), getCommitteeMemberById);

// Admin only
// Admin or Content Manager (content, no money).
router.use(protect, canManageContent);
router.post("/", upload.single("photo"), verifyUploadedFiles, createCommitteeMember);
router.put("/:id", validateObjectId(), upload.single("photo"), verifyUploadedFiles, updateCommitteeMember);
router.delete("/:id", validateObjectId(), deleteCommitteeMember);

export default router;