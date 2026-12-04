// server/middleware/pdfUploadMiddleware.js
//
// PDF-only uploads (member documents, rules & regulations). Same settings as
// uploadMiddleware.js (memory storage, UTF-8 filenames, 10 MB), but images are
// refused here. Always follow it with verifyUploadedFiles, which checks the
// real bytes start with "%PDF-".

import multer from "multer";
import { httpError } from "../utils/httpError.js";

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: MAX_PDF_BYTES, files: 1 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== "application/pdf") {
      return cb(httpError(400, "Only PDF files are allowed"));
    }
    cb(null, true);
  },
});

export default pdfUpload;
