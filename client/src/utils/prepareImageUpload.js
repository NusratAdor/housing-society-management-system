// client/src/utils/prepareImageUpload.js
//
// FE-FIX-027: check and shrink a photo in the browser BEFORE uploading.
// A phone photo is often 3–8 MB / 4000×3000 px. The backend stores at most
// 1600 px anyway (cloudinaryService), so sending the full file only costs
// the admin mobile data and time (10 gallery photos ≈ 40 MB → ≈ 4 MB).
//
// The server stays the authority: it still checks the real bytes, fixes
// rotation and resizes (backend verifyUpload + cloudinaryService). This
// file only saves bandwidth and gives an early, clear error message.
//
//   - Only JPG / PNG / WEBP (same list the backend accepts).
//   - The backend's 10 MB limit is checked on the file actually SENT
//     (a 12 MB phone photo becomes ~1 MB and is fine). Originals above
//     30 MB are refused up front to protect the phone's memory.
//   - Files ≤ 1.5 MB and ≤ 1600 px are sent unchanged.
//   - Phone rotation (EXIF) is applied while drawing, so the result is
//     upright; transparent PNGs are drawn on white (the backend does the
//     same). If anything fails, the original file is sent.

export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // backend limit
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;

const MAX_SIDE = 1600;
const SKIP_BELOW_BYTES = 1.5 * 1024 * 1024;
const JPEG_QUALITY = 0.85;

// Returns an error message, or null when the file may be uploaded.
export const validateImageFile = (file) => {
  if (!file) return "No file selected.";
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return `"${file.name}" is not a JPG, PNG or WEBP image.`;
  }
  if (file.size > MAX_SOURCE_BYTES) {
    return `"${file.name}" is larger than 30 MB.`;
  }
  return null;
};

const loadBitmap = async (file) => {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fall back to <img> below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode(); // browsers apply EXIF rotation to <img> by default
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

export async function prepareImageUpload(file) {
  if (!file || !ALLOWED_IMAGE_TYPES.includes(file.type)) return file;

  let source;
  try {
    source = await loadBitmap(file);
    const width = source.width;
    const height = source.height;
    const longest = Math.max(width, height);

    if (file.size <= SKIP_BELOW_BYTES && longest <= MAX_SIDE) return file;

    const scale = Math.min(1, MAX_SIDE / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; // transparent areas → white, like the server
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob || blob.size >= file.size) return file; // no gain → original

    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
  } catch {
    return file; // never block an upload because shrinking failed
  } finally {
    source?.close?.();
  }
}

// Validates, shrinks one by one (low memory on phones) and checks the
// backend limit on the result. Throws an Error with a message for the UI.
export async function prepareImagesForUpload(files) {
  const prepared = [];
  for (const file of files) {
    const problem = validateImageFile(file);
    if (problem) throw new Error(problem);
    const ready = await prepareImageUpload(file);
    if (ready.size > MAX_UPLOAD_BYTES) {
      throw new Error(`"${file.name}" is still larger than 10 MB. Please choose a smaller photo.`);
    }
    prepared.push(ready);
  }
  return prepared;
}
