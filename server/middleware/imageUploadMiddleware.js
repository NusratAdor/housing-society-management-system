// server/middleware/imageUploadMiddleware.js
//
// Dedicated upload middleware for PHOTO-ONLY contexts — Committee
// member photos, Gallery images. Deliberately separate from
// uploadMiddleware.js (which also accepts PDFs, for notice
// attachments where that's appropriate).
//
// Two differences from uploadMiddleware.js, both intentional:
//   1. No PDF acceptance — a photo field should never silently accept
//      a document that can't render as an <img>.
//   2. (Was 5MB.) Now 10MB per file: a modern phone photo (12-50 MP) can be
//      6-12MB, and the server re-compresses every image to ~1600px / ~200-400KB
//      before storing it (cloudinaryService.uploadImage), so the upload size
//      limit only protects memory. 10 files x 10MB = 100MB worst case, fine on
//      the VPS. The frontend should ALSO shrink photos before upload (faster on
//      mobile data); this limit is the safety net.
//      (Old note:) 5MB per file, not 10MB — comfortably covers a real phone photo
//      with headroom, while keeping memory usage sane. multer buffers
//      uploads in memory (memoryStorage) before forwarding to
//      Cloudinary, so the per-file cap directly controls how much
//      memory a single request can consume — this matters most for
//      Gallery, which accepts up to 10 files per request
//      (10 × 5MB = 50MB worst case, versus 100MB at the old 10MB cap).

import multer from "multer";
import { httpError } from "../utils/httpError.js";

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const allowed = ["image/jpeg", "image/png", "image/webp"];

  if (!allowed.includes(file.mimetype)) {
    // 400 (not 500): the central errorHandler honours statusCode.
    return cb(httpError(400, "Only JPG, PNG, or WEBP images are allowed"));
  }

  cb(null, true);
};

const imageUpload = multer({
  storage,
  // Browsers send UTF-8 filenames; multer's default (latin1) garbles Bangla
  // names like "নোটিশ.jpg".
  defParamCharset: "utf8",
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB per image (re-compressed on the server)
    files: 10,
  },
  fileFilter,
});

export default imageUpload;