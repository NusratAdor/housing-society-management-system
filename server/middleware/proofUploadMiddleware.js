// server/middleware/proofUploadMiddleware.js
//
// Optional proof for a manual payment: ONE file, field "proof",
// JPG / PNG / WEBP / PDF, max 5 MB, kept in memory (goes to the private
// "payment-proofs" bucket). Run verifyUploadedFiles after it: that checks the
// real bytes (decodable image / %PDF- header), not the browser's claim.
import multer from "multer";
import sharp from "sharp";
import { httpError } from "../utils/httpError.js";

export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

const proofUpload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: MAX_PROOF_BYTES, files: 1, fields: 20 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED.includes(file.mimetype)) {
      return cb(httpError(400, "Proof must be a JPG, PNG, WEBP image or a PDF"));
    }
    cb(null, true);
  },
}).single("proof");

export const uploadProof = (req, res, next) =>
  proofUpload(req, res, (error) => {
    if (error?.code === "LIMIT_FILE_SIZE") return next(httpError(400, "Proof file is larger than 5 MB"));
    return next(error);
  });

// After verifyUploadedFiles: store the type the bytes really are, so the file
// is later served with a correct Content-Type (served with nosniff).
export const setDetectedProofType = async (req, res, next) => {
  try {
    if (req.file && req.file.mimetype !== "application/pdf") {
      const { format } = await sharp(req.file.buffer).metadata();
      req.file.mimetype = `image/${format === "jpeg" ? "jpeg" : format}`;
    }
    next();
  } catch (error) {
    next(error);
  }
};
