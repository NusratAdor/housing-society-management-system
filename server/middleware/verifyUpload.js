// server/middleware/verifyUpload.js
//
// Runs AFTER multer, BEFORE the controller. multer only checks the
// mimetype the browser DECLARED, which anyone can fake (rename virus.exe to
// photo.jpg and the browser still says image/jpeg). This checks the real
// bytes:
//   - PDF   -> file must start with "%PDF-"
//   - image -> sharp must be able to read it as JPEG/PNG/WEBP, and its
//              pixel count must be sane (blocks "decompression bombs": a
//              small file that expands to gigabytes of RAM when decoded).
// A bad file becomes a clean 400 through the central errorHandler, instead
// of a 500 from inside the controller.
//
// Usage: router.post("/", upload.single("image"), verifyUploadedFiles, createX);

import sharp from "sharp";
import { httpError } from "../utils/httpError.js";

// ~50 MP phone cameras (8160 x 6120 = 49.9 MP) pass; absurd sizes do not.
export const MAX_IMAGE_PIXELS = 70_000_000;

const IMAGE_FORMATS = new Set(["jpeg", "png", "webp"]);
const PDF_SIGNATURE = Buffer.from("%PDF-");

export const verifyUploadedFiles = async (req, res, next) => {
  const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : [];

  for (const file of files) {
    if (file.mimetype === "application/pdf") {
      if (!file.buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
        throw httpError(400, `"${file.originalname}" is not a valid PDF file`);
      }
      continue;
    }

    let meta = null;
    try {
      // metadata() reads only the header: cheap, no full decode.
      meta = await sharp(file.buffer).metadata();
    } catch {
      meta = null;
    }

    if (!meta || !IMAGE_FORMATS.has(meta.format)) {
      throw httpError(400, `"${file.originalname}" is not a valid JPG, PNG or WEBP image`);
    }

    if ((meta.width || 0) * (meta.height || 0) > MAX_IMAGE_PIXELS) {
      throw httpError(400, `"${file.originalname}" has too many pixels (max ~70 megapixels)`);
    }
  }

  next();
};
