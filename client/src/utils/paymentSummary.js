// What a queued payment is for, read straight from the Payment document the
// server already returns. Labels only, no financial maths.
//
// With `coverage` (sent by the admin lists) it names the real months:
//   "Oct – Nov 2026 (2 months) · Gate repair · ৳300 to credit"
// Without it (older responses) it falls back to counts: "2 monthly dues".
import { formatTaka } from "./formatMoney";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = ({ month, year }) => `${MONTHS[month - 1]} ${year}`;
const index = ({ month, year }) => year * 12 + month;

// Consecutive months become one range; a gap starts a new piece.
//   [Oct 26, Nov 26]          → "Oct – Nov 2026"
//   [Dec 25, Jan 26, Feb 26]  → "Dec 2025 – Feb 2026"
//   [Nov 26]                  → "Nov 2026"
export const formatMonthList = (months = []) => {
  if (months.length === 0) return "";
  const sorted = [...months].sort((a, b) => index(a) - index(b));
  const runs = [];
  for (const m of sorted) {
    const last = runs.at(-1);
    if (last && index(m) === index(last.to) + 1) last.to = m;
    else runs.push({ from: m, to: m });
  }
  return runs
    .map(({ from, to }) => {
      if (index(from) === index(to)) return label(from);
      if (from.year === to.year) return `${MONTHS[from.month - 1]} – ${label(to)}`;
      return `${label(from)} – ${label(to)}`;
    })
    .join(", ");
};

export const describePaymentContents = (payment) => {
  const advance = payment.advanceAmount ?? 0;
  const parts = [];

  if (payment.coverage) {
    const { months = [], extras = [] } = payment.coverage;
    if (months.length) {
      parts.push(
        `${formatMonthList(months)}${months.length > 1 ? ` (${months.length} months)` : ""}`,
      );
    }
    for (const extra of extras) parts.push(extra.label);
  } else {
    const monthly = payment.pendingMonthlyIds?.length ?? 0;
    const extra = payment.pendingExtraIds?.length ?? 0;
    if (monthly) parts.push(`${monthly} monthly due${monthly > 1 ? "s" : ""}`);
    if (extra) parts.push(`${extra} extra charge${extra > 1 ? "s" : ""}`);
  }

  if (advance) parts.push(`${formatTaka(advance)} to credit`);
  return parts.join(" · ") || "—";
};
