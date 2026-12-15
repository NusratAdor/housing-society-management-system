// server/utils/monthGroups.js
//
// Joins consecutive months with the same amount into one line, so a member
// with many months (e.g. 138 unpaid months since July 2015) gets a short,
// readable email or notice instead of 138 rows.
//
//   [{ month: 7, year: 2015, amount: 100 }, … 72 rows …, { month: 7, year: 2021, amount: 300 }, …]
//   → [{ label: "Jul 2015 – Jun 2021 (72 × ৳100)", amount: 7200, count: 72 },
//      { label: "Jul 2021 – Dec 2026 (66 × ৳300)", amount: 19800, count: 66 }]
//
// A single month keeps its full name ("December 2026"). Only the display is
// grouped: every amount is the exact sum of the rows it replaces.

const LONG = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SHORT = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const taka = (n) => `৳${Number(n || 0).toLocaleString("en-US")}`;
const indexOf = ({ month, year }) => year * 12 + (month - 1);

export const groupMonthRows = (items = []) => {
  const sorted = [...items].sort((a, b) => indexOf(a) - indexOf(b));
  const groups = [];

  for (const item of sorted) {
    const last = groups.at(-1);
    if (last && last.unit === item.amount && indexOf(last.to) + 1 === indexOf(item)) {
      last.to = item;
      last.count += 1;
      last.amount += item.amount;
    } else {
      groups.push({ from: item, to: item, unit: item.amount, count: 1, amount: item.amount });
    }
  }

  return groups.map((g) => ({
    label:
      g.count === 1
        ? `${LONG[g.from.month]} ${g.from.year}`
        : `${SHORT[g.from.month]} ${g.from.year} – ${SHORT[g.to.month]} ${g.to.year} ` +
          `(${g.count} × ${taka(g.unit)})`,
    amount: g.amount,
    count: g.count,
  }));
};
