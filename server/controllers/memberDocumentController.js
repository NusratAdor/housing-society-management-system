// server/controllers/memberDocumentController.js
//
// Optional member documents (deed / দলিল and similar PDFs).
//   - Member (active only): list, upload, download, delete OWN documents.
//   - Admin: list and download any member's documents (read-only).
// Files are in a private bucket and are streamed through these handlers, so
// a document can never be opened without passing the auth check first.

import Member from "../models/Member.js";
import MemberDocument from "../models/MemberDocument.js";
import { httpError } from "../utils/httpError.js";
import {
  PRIVATE_BUCKET,
  uploadPdf,
  downloadPdf,
  removeFile,
  sendPdf,
} from "../services/documentStorageService.js";

export const MAX_DOCUMENTS_PER_MEMBER = 10;
const TITLE_MAX = 120;

const LIST_FIELDS = "title originalName fileSize createdAt";

const toResponse = (doc) => ({
  _id: doc._id,
  title: doc.title,
  originalName: doc.originalName,
  fileSize: doc.fileSize,
  createdAt: doc.createdAt,
});

// ─── Member ──────────────────────────────────────────────────────────────

export const listMyDocuments = async (req, res, next) => {
  try {
    const documents = await MemberDocument.find({ member: req.member._id })
      .sort({ createdAt: -1 })
      .select(LIST_FIELDS)
      .lean();
    return res.json({ success: true, documents, limit: MAX_DOCUMENTS_PER_MEMBER });
  } catch (error) {
    return next(error);
  }
};

export const uploadMyDocument = async (req, res, next) => {
  try {
    const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
    if (!title) throw httpError(400, "Document title is required");
    if (title.length > TITLE_MAX) {
      throw httpError(400, `Title must be under ${TITLE_MAX} characters`);
    }
    if (!req.file) throw httpError(400, "Please choose a PDF file");

    const count = await MemberDocument.countDocuments({ member: req.member._id });
    if (count >= MAX_DOCUMENTS_PER_MEMBER) {
      throw httpError(
        400,
        `You can keep up to ${MAX_DOCUMENTS_PER_MEMBER} documents. Delete one to add another.`
      );
    }

    // Upload first, then save. If the save fails, remove the uploaded file.
    const storagePath = await uploadPdf({
      bucket: PRIVATE_BUCKET,
      folder: `members/${req.member._id}`,
      file: req.file,
    });

    let document;
    try {
      document = await MemberDocument.create({
        member: req.member._id,
        title,
        originalName: req.file.originalname,
        storagePath,
        fileSize: req.file.size,
        uploadedBy: req.clerkUserId,
      });
    } catch (error) {
      await removeFile({ bucket: PRIVATE_BUCKET, path: storagePath });
      throw error;
    }

    return res.status(201).json({ success: true, document: toResponse(document) });
  } catch (error) {
    return next(error);
  }
};

export const downloadMyDocument = async (req, res, next) => {
  try {
    const document = await MemberDocument.findOne({
      _id: req.params.id,
      member: req.member._id,
    }).lean();
    if (!document) throw httpError(404, "Document not found");

    const buffer = await downloadPdf({ bucket: PRIVATE_BUCKET, path: document.storagePath });
    return sendPdf(res, buffer, document.originalName);
  } catch (error) {
    return next(error);
  }
};

export const deleteMyDocument = async (req, res, next) => {
  try {
    const document = await MemberDocument.findOneAndDelete({
      _id: req.params.id,
      member: req.member._id,
    });
    if (!document) throw httpError(404, "Document not found");

    await removeFile({ bucket: PRIVATE_BUCKET, path: document.storagePath });
    return res.json({ success: true, message: "Document deleted" });
  } catch (error) {
    return next(error);
  }
};

// ─── Admin (read-only) ───────────────────────────────────────────────────

export const adminListMemberDocuments = async (req, res, next) => {
  try {
    const exists = await Member.exists({ _id: req.params.memberId });
    if (!exists) throw httpError(404, "Member not found");

    const documents = await MemberDocument.find({ member: req.params.memberId })
      .sort({ createdAt: -1 })
      .select(LIST_FIELDS)
      .lean();
    return res.json({ success: true, documents });
  } catch (error) {
    return next(error);
  }
};

export const adminDownloadMemberDocument = async (req, res, next) => {
  try {
    const document = await MemberDocument.findOne({
      _id: req.params.documentId,
      member: req.params.memberId,
    }).lean();
    if (!document) throw httpError(404, "Document not found");

    const buffer = await downloadPdf({ bucket: PRIVATE_BUCKET, path: document.storagePath });
    return sendPdf(res, buffer, document.originalName);
  } catch (error) {
    return next(error);
  }
};
