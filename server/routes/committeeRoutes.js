// routes/committeeRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { isAdmin } from "../middleware/adminMiddleware.js";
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
router.use(protect, isAdmin);
router.post("/", upload.single("photo"), verifyUploadedFiles, createCommitteeMember);
router.put("/:id", validateObjectId(), upload.single("photo"), verifyUploadedFiles, updateCommitteeMember);
router.delete("/:id", validateObjectId(), deleteCommitteeMember);

export default router;