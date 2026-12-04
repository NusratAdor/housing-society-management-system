// routes/noticeRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";
import upload from "../middleware/uploadMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";
import {
  createNotice,
  getNotices,
  getNoticeById,
  updateNotice,
  deleteNotice,
} from "../controllers/noticeController.js";

const router = express.Router();

// Public routes
router.get("/", getNotices);
router.get("/:id", validateObjectId(), getNoticeById);

// Admin-only routes
router.use(protect, canManageContent);   
router.post("/", upload.single("image"), verifyUploadedFiles, createNotice);
router.put("/:id", validateObjectId(), upload.single("image"), verifyUploadedFiles, updateNotice);
router.delete("/:id", validateObjectId(), deleteNotice);

export default router;