import { ALLOWED_PLOT_SIZES } from "../constants/plotConstants.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Text field: must be a string, not empty after trim, not longer than max.
// Returns the trimmed string, or null if invalid.
export const cleanText = (value, maxLength) => {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > maxLength) return null;
  return text;
};

// Returns a lowercase valid email, or null.
export const normalizeEmail = (value) => {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) return null;
  return email;
};

// Optional email (e.g. the nominee's): empty or missing → { email: undefined };
// anything else must be a valid email → { email }, otherwise { error: true }.
export const normalizeOptionalEmail = (value) => {
  if (value === undefined || value === null) return { email: undefined };
  if (typeof value !== "string") return { error: true };
  if (!value.trim()) return { email: undefined };
  const email = normalizeEmail(value);
  return email ? { email } : { error: true };
};

// Membership number: digits only, no leading zeros, never 0.
// Accepts 101 or "101" or "010". Always returns a canonical STRING ("10"), or null.
export const normalizeMembershipNo = (value) => {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value !== "string") return null;

  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;

  const withoutZeros = text.replace(/^0+/, ""); // "010" -> "10", "000" -> ""
  if (!withoutZeros || withoutZeros.length > 5) return null;
  return withoutZeros;
};

// Plot number has no fixed format (AD-10, AD 10, AA/5 ...).
// Only: string, tidy spaces, uppercase, 1-10 chars (same limit as the Member schema).
export const normalizePlotNo = (value) => {
  if (typeof value !== "string") return null;
  const plotNo = value.trim().replace(/\s+/g, " ").toUpperCase();
  if (!plotNo || plotNo.length > 10) return null;
  return plotNo;
};

// Accepts 13 or "13" (dropdowns often send strings). Rejects arrays/objects/null.
export const normalizePlotSize = (value) => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const size = Number(value);
  return ALLOWED_PLOT_SIZES.includes(size) ? size : null;
};

// NEW (production fix): ONE plots rule for registration, own-profile update
// and admin update, so the three paths can no longer disagree.
// Returns { plots } on success or { error } with a user-facing message.
export const normalizePlots = (plots) => {
  if (!Array.isArray(plots) || plots.length === 0) {
    return { error: "At least one plot is required" };
  }

  const normalized = plots.map((plot) => ({
    plotNo: normalizePlotNo(plot?.plotNo),
    plotSize: normalizePlotSize(plot?.plotSize),
  }));

  if (normalized.some((p) => !p.plotNo || p.plotSize === null)) {
    return { error: "Each plot must have a valid plot number and plot size" };
  }

  if (new Set(normalized.map((p) => p.plotNo)).size !== normalized.length) {
    return { error: "Duplicate plot numbers are not allowed" };
  }

  return { plots: normalized };
};
