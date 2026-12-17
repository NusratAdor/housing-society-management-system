// routes/eventRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";
// Event images are photos: the photo-only middleware (no PDFs).
import upload from "../middleware/imageUploadMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";
import {
  getPublicEvents,
  getPublicEventById,
  getEvents,
  createEvent,
  updateEvent,
  deleteEvent,
} from "../controllers/eventController.js";

const router = express.Router();

// Public
router.get("/public", getPublicEvents);
router.get("/public/:id", validateObjectId(), getPublicEventById);

// Admin only
// Admin or Content Manager (content, no money).
router.use(protect, canManageContent);
router.get("/", getEvents);
router.post("/", upload.single("image"), verifyUploadedFiles, createEvent);
router.put("/:id", validateObjectId(), upload.single("image"), verifyUploadedFiles, updateEvent);
router.delete("/:id", validateObjectId(), deleteEvent);

export default router;