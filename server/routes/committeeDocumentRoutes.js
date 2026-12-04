// server/routes/committeeDocumentRoutes.js
//
// Rules & regulations PDFs (per committee/section).
//   GET    /api/committee-documents[?category=executiveCommittee]  public
//   POST   /api/committee-documents          admin (multipart: file + fields)
//   PUT    /api/committee-documents/:id      admin (file optional)
//   DELETE /api/committee-documents/:id      admin
// Admin-only, same as Manage Committee (routes/committeeRoutes.js).

import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { isAdmin } from "../middleware/adminMiddleware.js";
import pdfUpload from "../middleware/pdfUploadMiddleware.js";
import { verifyUploadedFiles } from "../middleware/verifyUpload.js";
import { validateObjectId } from "../middleware/validateObjectId.js";
import {
  getCommitteeDocuments,
  createCommitteeDocument,
  updateCommitteeDocument,
  deleteCommitteeDocument,
} from "../controllers/committeeDocumentController.js";

const router = express.Router();

router.get("/", getCommitteeDocuments);

router.use(protect, isAdmin);
router.post("/", pdfUpload.single("file"), verifyUploadedFiles, createCommitteeDocument);
router.put("/:id", validateObjectId(), pdfUpload.single("file"), verifyUploadedFiles, updateCommitteeDocument);
router.delete("/:id", validateObjectId(), deleteCommitteeDocument);

export default router;
