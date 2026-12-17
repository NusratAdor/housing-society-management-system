// "max" metadata: checks each country's real number ranges, not only the
// length. With the default ("min") data, 06598003786 (right length, but not a
// real Bangladeshi number) was accepted. Server only: the browser bundle keeps
// the small data, the server is the authority and its message is shown.
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

/**
 * Normalize a phone number into canonical E.164 format.
 *
 * Examples:
 *
 * Bangladesh:
 *   01712345678
 *   +8801712345678
 *   8801712345678
 *
 * All become:
 *   +8801712345678
 *
 * International:
 *   +14155552671
 *   +447911123456
 *
 * remain canonical E.164 values.
 *
 * For numbers without a country code, Bangladesh is assumed.
 * International numbers should preferably be supplied with +countryCode.
 */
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

/**
 * Validate a phone number.
 *
 * Supports:
 *   - Bangladesh numbers
 *   - International numbers
 *
 * Canonical storage format:
 *   E.164
 */
/**
 * Bangladeshi mobile number (bKash / Nagad / Rocket / Upay accounts are
 * mobile numbers). Returns E.164 "+8801XXXXXXXXX", or "" if it is not a
 * valid BD mobile (landlines and foreign numbers are refused).
 *   "01711-944677" -> "+8801711944677"     "+14155552671" -> ""
 */
export const normalizeBdMobile = (input) => {
  const e164 = normalizePhone(input);
  return /^\+8801[3-9]\d{8}$/.test(e164) ? e164 : "";
};

export const isValidPhone = (input) => {
  return Boolean(normalizePhone(input));
};