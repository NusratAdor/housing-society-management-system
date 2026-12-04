// server/middleware/uploadMiddleware.js
//
// CHANGE: added application/pdf to allowed types.
// File size limit increased to 10MB to accommodate PDF files.
// resource_type handling is done in the controller via Cloudinary's
// "auto" option — multer itself just needs to accept the file.

import multer from "multer";
import { httpError } from "../utils/httpError.js";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const allowed = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
  ];

  if (!allowed.includes(file.mimetype)) {
    // 400 (not 500): the central errorHandler honours statusCode.
    return cb(httpError(400, "Only JPG, PNG, WEBP, and PDF files are allowed"));
  }

  cb(null, true);
};

const upload = multer({
  storage,
  // Browsers send UTF-8 filenames; multer's default (latin1) garbled Bangla
  // PDF names ("নোটিশ.pdf"), and the notice page shows that name to members.
  defParamCharset: "utf8",
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB — accommodates PDFs
  },
  fileFilter,
});

export default upload;