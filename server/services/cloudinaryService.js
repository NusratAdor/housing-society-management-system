// server/services/cloudinaryService.js
//
// One place for every Cloudinary image (gallery, committee, events, notice
// images). Member profile photos are NOT here: Clerk owns them.
//
// CHANGE (upload audit, 2026-12-04):
//   - .rotate(): phone photos store their orientation in EXIF. sharp strips
//     EXIF, so without auto-rotate a portrait photo was saved sideways.
//   - Fit inside 1600 x 1600 (was: width 1400 only). A very tall image was
//     not reduced before; 1600px is sharp on desktop and retina mobile.
//   - flatten(white): PNG transparency became black when converted to JPEG.
//   - mozjpeg: same quality, ~10-20% smaller files.
//   - limitInputPixels: refuses decompression bombs (also checked earlier
//     by middleware/verifyUpload.js).
//   - deleteImage() never throws. Deleting an old file is cleanup; a
//     Cloudinary hiccup must not fail (or half-finish) the admin's action.
//     A missed delete only leaves an orphan file, which is logged.
//
// Delivery tip (frontend): request sized, auto-format versions from the
// CDN instead of the full master, e.g.
//   .../image/upload/f_auto,q_auto,w_800/<public_id>   (card / list)
//   .../image/upload/f_auto,q_auto,w_1600/<public_id>  (full view)

import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import streamifier from "streamifier";
import { MAX_IMAGE_PIXELS } from "../middleware/verifyUpload.js";

const MAX_DIMENSION = 1600; // px, longest side
const JPEG_QUALITY = 80;

export const uploadImage = async (file, folder = "housing-system/gallery") => {
  if (!file) {
    throw new Error("No file uploaded");
  }

  // Typical result: a 6 MB / 4000x3000 phone photo -> ~250-400 KB, 1600x1200.
  const compressedBuffer = await sharp(file.buffer, { limitInputPixels: MAX_IMAGE_PIXELS })
    .rotate()
    .resize({
      width: MAX_DIMENSION,
      height: MAX_DIMENSION,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer();

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder, resource_type: "image" },
      (error, result) => (error ? reject(error) : resolve(result)),
    );
    streamifier.createReadStream(compressedBuffer).pipe(stream);
  });
};

// Best-effort cleanup. Never throws (see header).
export const deleteImage = async (publicId) => {
  if (!publicId) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image" });
  } catch (error) {
    console.error(`[Cloudinary] Could not delete ${publicId} (orphan file):`, error.message);
  }
};
