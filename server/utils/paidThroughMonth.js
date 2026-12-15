// server/utils/paidThroughMonth.js
//
// Upper limit for MemberSeat.paidThroughMonth ("YYYY-MM"): the current Dhaka
// month. paidThroughMonth is the office's record of the last month a member
// has paid for, up to the switch to this system.
//
// Advance paid at the office is NOT a future paidThroughMonth. It is entered
// as the seat's openingCredit and becomes normal credit at registration, so
// office advance and online advance follow one rule: credit is used month by
// month at that month's fee (owner decision 2026-12-15).
//
// Example (now = 2026-12): "2026-12" is OK, "2027-01" is refused.

import { getDhakaDateParts, toMonthKey } from "./dateTime.js";

export const getLatestAllowedPaidThroughMonth = () => {
  const { year, month } = getDhakaDateParts();
  return toMonthKey({ year, month });
};

// Error text, or null when `paidThroughMonth` ("YYYY-MM", already
// format-checked) is not later than `latest`. "YYYY-MM" strings compare correctly.
export const checkLatestPaidThrough = (paidThroughMonth, latest = getLatestAllowedPaidThroughMonth()) =>
  paidThroughMonth > latest
    ? `paidThroughMonth cannot be later than ${latest} (the current month). ` +
      "Enter advance paid at the office as openingCredit."
    : null;
