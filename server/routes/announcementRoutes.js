// routes/announcementRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { canManageContent } from "../middleware/staffMiddleware.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import {
  getAnnouncements,
  getActiveAnnouncement,
  createAnnouncement,
  updateAnnouncement,
  deleteAnnouncement,
} from "../controllers/announcementController.js";

const router = express.Router();

// Public — homepage banner reads this
router.get("/active", getActiveAnnouncement);

// Admin + Content Manager (canManageContent, same as notices/gallery).
// isAdmin only accepts a Member, so every Content Manager request got 403.
router.use(protect, canManageContent);
router.get("/", getAnnouncements);
router.post("/", createAnnouncement);
router.put("/:id", validateObjectId(), updateAnnouncement);
router.delete("/:id", validateObjectId(), deleteAnnouncement);

export default router;