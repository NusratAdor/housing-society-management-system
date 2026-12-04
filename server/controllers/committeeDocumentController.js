// server/controllers/committeeDocumentController.js
//
// Rules & regulations PDFs per committee/section.
//   - Public: list (optionally one category).
//   - Admin: create, update (title/description/order/category, optional new
//     PDF), delete.
// Update order: upload new file -> save -> delete old file. If the save
// fails, the new file is removed and the record still points at the old one.

import CommitteeDocument, { RULE_CATEGORIES } from "../models/CommitteeDocument.js";
import { httpError } from "../utils/httpError.js";
import {
  PUBLIC_BUCKET,
  uploadPdf,
  publicUrlFor,
  removeFile,
} from "../services/documentStorageService.js";

const TITLE_MAX = 150;
const DESCRIPTION_MAX = 500;
const PUBLIC_FIELDS = "category title description fileUrl originalName fileSize order updatedAt";

// Validates the fields present in body. `partial` = update (fields optional).
const readFields = (body = {}, { partial }) => {
  const fields = {};

  if (!partial || body.title !== undefined) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) throw httpError(400, "Title is required");
    if (title.length > TITLE_MAX) throw httpError(400, `Title must be under ${TITLE_MAX} characters`);
    fields.title = title;
  }

  if (!partial || body.category !== undefined) {
    if (!RULE_CATEGORIES.includes(body.category)) throw httpError(400, "Invalid section");
    fields.category = body.category;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== "string") throw httpError(400, "Invalid description");
    const description = body.description.trim();
    if (description.length > DESCRIPTION_MAX) {
      throw httpError(400, `Description must be under ${DESCRIPTION_MAX} characters`);
    }
    fields.description = description;
  }

  if (body.order !== undefined && body.order !== "") {
    const order = Number(body.order);
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      throw httpError(400, "Order must be a whole number from 0 to 999");
    }
    fields.order = order;
  }

  return fields;
};

export const getCommitteeDocuments = async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.category !== undefined) {
      if (!RULE_CATEGORIES.includes(req.query.category)) throw httpError(400, "Invalid section");
      filter.category = req.query.category;
    }

    const documents = await CommitteeDocument.find(filter)
      .sort({ category: 1, order: 1, createdAt: -1 })
      .select(PUBLIC_FIELDS)
      .lean();
    return res.json({ success: true, documents });
  } catch (error) {
    return next(error);
  }
};

export const createCommitteeDocument = async (req, res, next) => {
  try {
    const fields = readFields(req.body, { partial: false });
    if (!req.file) throw httpError(400, "Please choose a PDF file");

    const filePath = await uploadPdf({ bucket: PUBLIC_BUCKET, folder: "committee-rules", file: req.file });

    let document;
    try {
      document = await CommitteeDocument.create({
        ...fields,
        fileUrl: publicUrlFor(filePath),
        filePath,
        originalName: req.file.originalname,
        fileSize: req.file.size,
        createdBy: req.clerkUserId,
      });
    } catch (error) {
      await removeFile({ bucket: PUBLIC_BUCKET, path: filePath });
      throw error;
    }

    return res.status(201).json({ success: true, document });
  } catch (error) {
    return next(error);
  }
};

export const updateCommitteeDocument = async (req, res, next) => {
  try {
    const document = await CommitteeDocument.findById(req.params.id);
    if (!document) throw httpError(404, "Document not found");

    const fields = readFields(req.body, { partial: true });
    const oldPath = document.filePath;
    let newPath = null;

    if (req.file) {
      newPath = await uploadPdf({ bucket: PUBLIC_BUCKET, folder: "committee-rules", file: req.file });
      Object.assign(fields, {
        filePath: newPath,
        fileUrl: publicUrlFor(newPath),
        originalName: req.file.originalname,
        fileSize: req.file.size,
      });
    }

    Object.assign(document, fields, { updatedBy: req.clerkUserId });
    try {
      await document.save();
    } catch (error) {
      if (newPath) await removeFile({ bucket: PUBLIC_BUCKET, path: newPath });
      throw error;
    }

    if (newPath) await removeFile({ bucket: PUBLIC_BUCKET, path: oldPath });
    return res.json({ success: true, document });
  } catch (error) {
    return next(error);
  }
};

export const deleteCommitteeDocument = async (req, res, next) => {
  try {
    const document = await CommitteeDocument.findByIdAndDelete(req.params.id);
    if (!document) throw httpError(404, "Document not found");

    await removeFile({ bucket: PUBLIC_BUCKET, path: document.filePath });
    return res.json({ success: true, message: "Document deleted" });
  } catch (error) {
    return next(error);
  }
};
