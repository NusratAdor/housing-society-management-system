import { parsePhoneNumberFromString } from "libphonenumber-js";

export const normalizePhone = (input) => {
  if (!input || typeof input !== "string") {
    return "";
  }

  const value = input.trim();

  if (!value) {
    return "";
  }

  try {
    const phoneNumber = parsePhoneNumberFromString(value, "BD");

    if (!phoneNumber || !phoneNumber.isValid()) {
      return "";
    }

    return phoneNumber.number;
  } catch {
    return "";
  }
};

// Bangladeshi mobile only (bKash / Nagad / Rocket / Upay are mobile
// numbers). Same rule as the backend's normalizeBdMobile.
export const normalizeBdMobile = (input) => {
  const e164 = normalizePhone(input);
  return /^\+8801[3-9]\d{8}$/.test(e164) ? e164 : "";
};

// "01700000001" → "01700-000001" (easier to read and to type correctly).
export const formatBdMobile = (number) =>
  /^01\d{9}$/.test(number ?? "") ? `${number.slice(0, 5)}-${number.slice(5)}` : number;

export const isValidPhone = (input) => {
  return Boolean(normalizePhone(input));
};