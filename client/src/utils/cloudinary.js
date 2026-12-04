// client/src/utils/cloudinary.js
//
// FE-FIX-026: request a right-sized, modern-format copy of a Cloudinary
// image instead of the stored master (up to 1600 px, see backend
// cloudinaryService). Cloudinary builds and caches each size once.
//
//   f_auto   → WebP/AVIF when the browser supports it, JPEG otherwise
//   q_auto   → visually lossless compression
//   c_limit  → only shrinks, never enlarges or crops
//   w_<n>    → target width in px (pass ~2× the displayed width for
//              sharp images on high-density phone screens)
//
// Any other URL (blob: previews, Clerk avatars, local assets, a URL that
// already has a transformation) is returned unchanged.
//
// Example:
//   https://res.cloudinary.com/demo/image/upload/v1712/gohs/gallery/a.jpg
//   → https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_800/v1712/gohs/gallery/a.jpg

const UPLOAD_SEGMENT = "/image/upload/";

export const cloudinaryImage = (url, width) => {
  if (typeof url !== "string" || !url.includes("res.cloudinary.com")) return url;

  const index = url.indexOf(UPLOAD_SEGMENT);
  if (index === -1) return url;

  const head = url.slice(0, index + UPLOAD_SEGMENT.length);
  const rest = url.slice(index + UPLOAD_SEGMENT.length);

  // Already transformed (first path part is like "w_400" or "c_fill,w_300").
  if (/^[a-z]{1,3}_[^/]+\//.test(rest)) return url;

  const size = Number.isFinite(width) && width > 0 ? `,w_${Math.round(width)}` : "";
  return `${head}f_auto,q_auto,c_limit${size}/${rest}`;
};

// Display sizes used across the site (≈2× the CSS size).
export const IMG = {
  thumb: 160, // 48–64 px thumbnails
  avatar: 320, // 96–128 px round photos
  card: 800, // grid cards
  hero: 1400, // full-width detail images
};
