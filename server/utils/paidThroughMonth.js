// server/utils/paidThroughMonth.js
//
// Upper limit for MemberSeat.paidThroughMonth ("YYYY-MM").
//
// A seat's paidThroughMonth may be in the future: a member who paid the
// office in advance before joining the digital system (for example through
// May 2027, while it is December 2026). The rest of the system already
// treats such a seat as paid through that month: registration creates no
// charge, the monthly billing run skips it, and the dashboard and prepay
// plan start after it.
//
// Limit: current Dhaka month + 5 years (owner decision 2026-12-15). A later
// month is almost always a typo (e.g. 2062-05 for 2026-05) and would silently
// stop billing that member for decades, so it is refused with a clear message.
//
// This is only for advance paid at the office before joining. Online advance
// payment keeps its own limit (MAX_PREPAY_MONTHS in configs/paymentConfig.js).
//
// Example (now = 2026-12): latest allowed = "2031-12".

import { getDhakaDateParts, toMonthKey } from "./dateTime.js";

export const MAX_SEAT_PAID_AHEAD_MONTHS = 60; // 5 years

export const getLatestAllowedPaidThroughMonth = () => {
  const { year, month } = getDhakaDateParts();
  const index = year * 12 + (month - 1) + MAX_SEAT_PAID_AHEAD_MONTHS;
  return toMonthKey({ year: Math.floor(index / 12), month: (index % 12) + 1 });
};

// Error text, or null when `paidThroughMonth` ("YYYY-MM", already
// format-checked) is within the limit. "YYYY-MM" strings compare correctly.
export const checkLatestPaidThrough = (paidThroughMonth, latest = getLatestAllowedPaidThroughMonth()) =>
  paidThroughMonth > latest
    ? `paidThroughMonth cannot be later than ${latest} (at most 5 years ahead)`
    : null;
