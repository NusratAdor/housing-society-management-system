// server/services/pdfService.js
//
// Official documents: receipt, payment history, account statement and the
// admin reports (collection, outstanding dues, member directory).
//
// Layout rules (same for every document, like a bank statement):
//   - Black and white only, built-in Helvetica (prints and photocopies well).
//   - Header: society name + document title on the left, document facts
//     (number, date, period) on the right, one strong rule below.
//   - Tables: grey header band, thin row lines, numbers right-aligned with
//     2 decimals, totals row with a line above and a double line below.
//   - Wide reports (collection, outstanding, directory) are A4 landscape.
//   - Page 2+ repeats a small running header; every page has a footer with
//     the generated time and "Page X of Y".
//   - Plain words, no abbreviations in column headings.
// "BDT" is used instead of the taka sign: built-in Helvetica has no glyph for it.
//
// Data contracts (what each draw* function receives) are unchanged.

import PDFDocument from "pdfkit";
import {
  paymentMethodText,
  paymentReference,
  paymentChannelShort,
} from "../utils/paymentChannel.js";

const SOCIETY = "Government Officers' Housing Scheme";
const MARGIN = 45;
const FOOTER_SPACE = 48; // reserved at the bottom of every page

const BLACK = "#000000";
const GRAY_TEXT = "#555555";
const GRAY_LINE = "#CCCCCC";
const GRAY_BG = "#EFEFEF";

const MONTH_NAMES = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ── Formatters ────────────────────────────────────────────────────────────────

// Money: "1,25,600.00" would be Indian grouping; reports use the
// international "125,600.00" that Excel and banks print.
// Formatters are built ONCE: creating an Intl formatter per row made a
// large report (tens of thousands of rows) several times slower.
const MONEY_FMT = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COUNT_FMT = new Intl.NumberFormat("en-US");
const DHAKA_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "numeric", year: "numeric",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  timeZone: "Asia/Dhaka",
});

const money = (n) => MONEY_FMT.format(Number(n || 0));
const moneyOrDash = (n) => (Number(n || 0) === 0 ? "-" : money(n));
const bdt = (n) => `BDT ${money(n)}`;
const count = (n) => COUNT_FMT.format(Number(n || 0));
// "1 member" / "2 members"
const plural = (n, word) => `${count(n)} ${word}${Number(n) === 1 ? "" : "s"}`;

// Dhaka date parts, independent of the server timezone.
const dhakaParts = (d) =>
  Object.fromEntries(
    DHAKA_FMT
      .formatToParts(new Date(d))
      .filter((x) => x.type !== "literal")
      .map((x) => [x.type, x.value]),
  );

// "12 Dec 2026" (fixed 3-letter months: newer ICU prints "Sept").
const fmtDate = (d) => {
  const p = dhakaParts(d);
  return `${p.day} ${SHORT_MONTHS[Number(p.month) - 1]} ${p.year}`;
};
// "12 Dec 2026, 19:56"
const fmtDateTime = (d) => {
  const p = dhakaParts(d);
  return `${fmtDate(d)}, ${p.hour}:${p.minute}`;
};

// "+8801712345678" → "01712345678", the way phone numbers are written in Bangladesh.
const phoneText = (phone) => {
  const s = String(phone ?? "");
  return /^\+8801\d{9}$/.test(s) ? `0${s.slice(4)}` : s || "-";
};

// Plots without a unit word: "BB-10 (size 10), C-4 (size 6.5)".
const plotText = (plots = [], separator = ", ") =>
  Array.isArray(plots) && plots.length > 0
    ? plots.map((p) => `${p.plotNo} (size ${p.plotSize})`).join(separator)
    : "-";

// Amount in words, Bangladeshi style (lakh / crore), as printed on money
// receipts: 125600.50 → "Taka One Lakh Twenty Five Thousand Six Hundred
// and Fifty Paisa Only".
const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen",
  "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const belowHundred = (n) =>
  n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
const wholeInWords = (n) => {
  if (n === 0) return "Zero";
  const parts = [];
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;
  if (crore) parts.push(`${wholeInWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(belowHundred(rest));
  return parts.join(" ");
};
const amountInWords = (amount) => {
  const paisaTotal = Math.round(Number(amount || 0) * 100);
  const taka = Math.floor(paisaTotal / 100);
  const paisa = paisaTotal % 100;
  return `Taka ${wholeInWords(taka)}${paisa ? ` and ${belowHundred(paisa)} Paisa` : ""} Only`;
};

// "TrxID 8N7A6D5E4F" / "Receipt Book No 0001" / "" — the member's own reference.
const referenceText = (p) => {
  const ref = paymentReference(p);
  return ref ? `${ref.label} ${ref.value}` : "";
};

// ── Page geometry ─────────────────────────────────────────────────────────────

const contentWidth = (doc) => doc.page.width - MARGIN * 2;
const pageBottom = (doc) => doc.page.height - FOOTER_SPACE - 10;
const CONTINUED_TOP = MARGIN + 18; // page 2+: room for the running header

const pdfToBuffer = (doc) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", (err) => reject(err));
  });

const createDoc = ({ landscape = false } = {}) =>
  new PDFDocument({
    size: "A4",
    layout: landscape ? "landscape" : "portrait",
    margins: { top: MARGIN, bottom: FOOTER_SPACE, left: MARGIN, right: MARGIN },
    bufferPages: true,
  });

const newPage = (doc) => {
  doc.addPage();
  doc.y = CONTINUED_TOP;
};

const ensureSpace = (doc, needed) => {
  if (doc.y + needed > pageBottom(doc)) {
    newPage(doc);
    return true;
  }
  return false;
};

const hline = (doc, y, { color = GRAY_LINE, width = 0.5, x1 = MARGIN, x2 } = {}) => {
  doc
    .moveTo(x1, y)
    .lineTo(x2 ?? MARGIN + contentWidth(doc), y)
    .lineWidth(width)
    .strokeColor(color)
    .stroke();
};

// ── Building blocks ───────────────────────────────────────────────────────────

// Left: society + title (+ optional line under the title).
// Right: document facts, label/value pairs, right-aligned.
const drawHeader = (doc, { title, subtitle, facts = [] }) => {
  const width = contentWidth(doc);
  const top = MARGIN;

  doc.font("Helvetica-Bold").fontSize(9).fillColor(BLACK)
    .text(SOCIETY.toUpperCase(), MARGIN, top, { characterSpacing: 0.4, lineBreak: false });
  doc.font("Helvetica-Bold").fontSize(17)
    .text(title, MARGIN, top + 15, { lineBreak: false });
  let leftBottom = top + 36;
  if (subtitle) {
    doc.font("Helvetica").fontSize(9).fillColor(GRAY_TEXT)
      .text(subtitle, MARGIN, top + 38, { lineBreak: false });
    leftBottom = top + 50;
  }

  const factsWidth = 230;
  const labelWidth = 90;
  const fx = MARGIN + width - factsWidth;
  let fy = top + 2;
  for (const [label, value] of facts) {
    doc.font("Helvetica").fontSize(8.5).fillColor(GRAY_TEXT)
      .text(label, fx, fy, { width: labelWidth, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(8.5).fillColor(BLACK)
      .text(String(value ?? "-"), fx + labelWidth, fy, {
        width: factsWidth - labelWidth, align: "right", lineBreak: false,
      });
    fy += 13;
  }

  const bottom = Math.max(leftBottom, fy) + 8;
  hline(doc, bottom, { color: BLACK, width: 1.2 });
  doc.y = bottom + 14;
};

// Every page: footer. Page 2+: small running header.
const drawPageFrames = (doc, title) => {
  const range = doc.bufferedPageRange();
  const generated = fmtDateTime(new Date());

  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Writing below the bottom margin makes PDFKit add a blank page.
    doc.page.margins.bottom = 0;
    const width = contentWidth(doc);

    if (i > 0) {
      doc.font("Helvetica").fontSize(7.5).fillColor(GRAY_TEXT)
        .text(`${SOCIETY}  -  ${title}`, MARGIN, MARGIN - 14, { width, lineBreak: false });
    }

    const y = doc.page.height - 32;
    hline(doc, y - 7);
    doc.font("Helvetica").fontSize(7.5).fillColor(GRAY_TEXT)
      .text(`${SOCIETY}  |  Generated ${generated}`, MARGIN, y, { width, lineBreak: false })
      .text(`Page ${i + 1} of ${range.count}`, MARGIN, y, { width, align: "right", lineBreak: false });
  }
};

// Keeps a section title on the same page as the start of its content.
const drawSection = (doc, title, { x = MARGIN, width } = {}) => {
  const w = width ?? contentWidth(doc);
  ensureSpace(doc, 110);
  const y = doc.y + 6;
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(BLACK)
    .text(title.toUpperCase(), x, y, { width: w, characterSpacing: 0.5, lineBreak: false });
  hline(doc, y + 13, { color: BLACK, width: 0.6, x1: x, x2: x + w });
  doc.y = y + 20;
};

// Label / value rows inside a column. Returns the bottom y.
const drawFieldList = (doc, rows, { x = MARGIN, width, labelWidth = 105, startY, alignValues } = {}) => {
  const w = width ?? contentWidth(doc);
  let y = startY ?? doc.y;
  for (const [label, value] of rows) {
    doc.font("Helvetica").fontSize(9).fillColor(GRAY_TEXT)
      .text(label, x, y, { width: labelWidth - 6, lineBreak: false });
    doc.font("Helvetica").fontSize(9).fillColor(BLACK);
    const text = String(value ?? "-");
    const h = doc.heightOfString(text, { width: w - labelWidth });
    doc.text(text, x + labelWidth, y, { width: w - labelWidth, align: alignValues || "left" });
    y += Math.max(h, 11) + 5;
  }
  return y;
};

// Two side-by-side blocks (e.g. RECEIVED FROM | PAYMENT DETAILS).
const drawTwoBlocks = (doc, left, right) => {
  const width = contentWidth(doc);
  const gap = 24;
  const colW = (width - gap) / 2;
  ensureSpace(doc, 110);
  const top = doc.y;

  const block = (b, x) => {
    doc.y = top;
    drawSection(doc, b.title, { x, width: colW });
    return drawFieldList(doc, b.rows, {
      x, width: colW, labelWidth: b.labelWidth ?? 100, alignValues: b.alignValues,
    });
  };
  const bottom = Math.max(block(left, MARGIN), block(right, MARGIN + colW + gap));
  doc.y = bottom + 6;
};

// Summary lines: { label, value, level?: 1 (indented), total?: true }.
const drawSummary = (doc, rows, { width } = {}) => {
  const w = width ?? Math.min(contentWidth(doc), 360);
  for (const row of rows) {
    ensureSpace(doc, 20);
    const y = doc.y;
    if (row.total) hline(doc, y, { color: BLACK, width: 0.6, x2: MARGIN + w });
    const indent = row.level ? 14 : 0;
    doc.font(row.total ? "Helvetica-Bold" : "Helvetica").fontSize(9)
      .fillColor(row.level ? GRAY_TEXT : BLACK)
      .text(row.label, MARGIN + indent, y + 5, { width: w - 130 - indent, lineBreak: false });
    doc.fillColor(BLACK)
      .text(String(row.value), MARGIN + w - 130, y + 5, { width: 130, align: "right", lineBreak: false });
    doc.y = y + 18;
  }
  doc.y += 10;
};

const drawNotes = (doc, lines) => {
  const list = lines.filter(Boolean);
  if (list.length === 0) return;
  const width = contentWidth(doc);
  doc.font("Helvetica").fontSize(8);
  const needed = list.reduce((s, l) => s + doc.heightOfString(l, { width: width - 14 }) + 3, 20);
  ensureSpace(doc, needed);
  let y = doc.y + 8;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(BLACK).text("Notes", MARGIN, y, { lineBreak: false });
  y += 12;
  list.forEach((line, i) => {
    doc.font("Helvetica").fontSize(8).fillColor(GRAY_TEXT)
      .text(`${i + 1}.`, MARGIN, y, { width: 14, lineBreak: false })
      .text(line, MARGIN + 14, y, { width: width - 14 });
    y = doc.y + 3;
  });
  doc.y = y;
};

const drawEmpty = (doc, text) => {
  ensureSpace(doc, 30);
  doc.font("Helvetica").fontSize(9).fillColor(GRAY_TEXT)
    .text(text, MARGIN, doc.y + 4, { width: contentWidth(doc) });
  doc.y += 14;
};

// ── Table ─────────────────────────────────────────────────────────────────────
// columns: [{ label, width, align? }]  — widths are scaled to the page width.
// rows: [{ cells: [...], note?, bold?, total? }]

const CELL_PAD_X = 5;
const CELL_PAD_Y = 6;

const layoutColumns = (doc, columns) => {
  const sum = columns.reduce((s, c) => s + c.width, 0);
  const scale = contentWidth(doc) / sum;
  let x = MARGIN;
  return columns.map((c) => {
    const col = { ...c, x, width: c.width * scale };
    x += col.width;
    return col;
  });
};

const drawTableHeader = (doc, cols) => {
  doc.font("Helvetica-Bold").fontSize(7.5);
  const h =
    Math.max(...cols.map((c) => doc.heightOfString(c.label, { width: c.width - CELL_PAD_X * 2 }))) +
    CELL_PAD_Y * 2;
  const y = doc.y;
  doc.rect(MARGIN, y, contentWidth(doc), h).fill(GRAY_BG);
  for (const c of cols) {
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(BLACK)
      .text(c.label, c.x + CELL_PAD_X, y + CELL_PAD_Y, {
        width: c.width - CELL_PAD_X * 2, align: c.align || "left",
      });
  }
  hline(doc, y + h, { color: BLACK, width: 0.6 });
  doc.y = y + h;
};

const drawTable = (doc, columns, rows) => {
  const cols = layoutColumns(doc, columns);
  const width = contentWidth(doc);
  ensureSpace(doc, 70);
  drawTableHeader(doc, cols);

  for (const row of rows) {
    const font = row.bold || row.total ? "Helvetica-Bold" : "Helvetica";
    doc.font(font).fontSize(8.5);
    const cellH = Math.max(
      ...row.cells.map((cell, i) =>
        doc.heightOfString(String(cell ?? ""), { width: cols[i].width - CELL_PAD_X * 2 }),
      ),
      10,
    );
    let noteH = 0;
    if (row.note) {
      doc.font("Helvetica").fontSize(7.5);
      noteH = doc.heightOfString(row.note, { width: width - CELL_PAD_X * 2 }) + 3;
    }
    const rowH = cellH + noteH + CELL_PAD_Y * 2;

    if (doc.y + rowH > pageBottom(doc)) {
      newPage(doc);
      drawTableHeader(doc, cols);
    }
    const y = doc.y;

    if (row.total) hline(doc, y, { color: BLACK, width: 0.8 });

    row.cells.forEach((cell, i) => {
      doc.font(font).fontSize(8.5).fillColor(BLACK)
        .text(String(cell ?? ""), cols[i].x + CELL_PAD_X, y + CELL_PAD_Y, {
          width: cols[i].width - CELL_PAD_X * 2, align: cols[i].align || "left",
        });
    });

    if (row.note) {
      doc.font("Helvetica").fontSize(7.5).fillColor(GRAY_TEXT)
        .text(row.note, MARGIN + CELL_PAD_X, y + CELL_PAD_Y + cellH + 3, {
          width: width - CELL_PAD_X * 2,
        });
    }

    if (row.total) {
      // Accounting style: double line under the total.
      hline(doc, y + rowH, { color: BLACK, width: 0.6 });
      hline(doc, y + rowH + 2, { color: BLACK, width: 0.6 });
      doc.y = y + rowH + 6;
    } else {
      hline(doc, y + rowH);
      doc.y = y + rowH;
    }
  }
  doc.y += 4;
};

const describeItem = (item) =>
  item.type === "extra" && item.purpose ? `${item.description} - ${item.purpose}` : item.description;

// ─── Receipt ──────────────────────────────────────────────────────────────────

export const drawReceipt = async ({ payment, member, lineItems }) => {
  const doc = createDoc();
  const bufferPromise = pdfToBuffer(doc);

  drawHeader(doc, {
    title: "Payment Receipt",
    facts: [
      ["Receipt No", payment.receiptNumber],
      ["Receipt Date", fmtDate(payment.paidAt)],
    ],
  });

  // Offline money reaches the society before the office accepts it:
  // "Paid On" is when it was sent or handed over.
  const reference = paymentReference(payment);
  const sentOn =
    payment.gateway === "manual" && payment.receivedAt ? fmtDate(payment.receivedAt) : null;
  const paidOn = sentOn && sentOn !== fmtDate(payment.paidAt) ? sentOn : null;

  drawTwoBlocks(
    doc,
    {
      title: "Received From",
      rows: [
        ["Name", member.name],
        ["Membership No", member.membershipNo],
        ["Plot", plotText(member.plots)],
      ],
    },
    {
      title: "Payment Details",
      rows: [
        ["Paid By", paymentMethodText(payment)],
        ...(reference ? [[reference.label, reference.value]] : []),
        ...(paidOn ? [["Paid On", paidOn]] : []),
      ],
    },
  );

  drawSection(doc, "Payment For");
  drawTable(
    doc,
    [
      { label: "DESCRIPTION", width: 380 },
      { label: "AMOUNT (BDT)", width: 115, align: "right" },
    ],
    [
      ...lineItems.map((item) => ({ cells: [describeItem(item), money(item.amount)] })),
      { cells: ["Total Received", money(payment.amount)], total: true },
    ],
  );

  ensureSpace(doc, 60);
  doc.y += 4;
  drawFieldList(doc, [["Amount in words", amountInWords(payment.amount)]], { labelWidth: 105 });

  drawNotes(doc, [
    "This is a computer-generated receipt. No signature is needed.",
    "Please keep this receipt for your records.",
  ]);

  drawPageFrames(doc, "Payment Receipt");
  doc.end();
  return bufferPromise;
};

// ─── Member: Payment History ──────────────────────────────────────────────────
// Kept deliberately simple for members: what was paid, when, how, and for
// what. The split into dues / credit lives in the "For" text, not in columns.

const monthKey = (i) => i.year * 12 + i.month;

// "Sep 2026 to Nov 2026 (3 months), Gate repair, 500.00 added to credit"
const forText = (p) => {
  const items = Array.isArray(p.breakdown) ? p.breakdown : [];
  if (items.length === 0) return p.covers || "-";

  const months = items
    .filter((i) => i.type === "monthly")
    .sort((a, b) => monthKey(a) - monthKey(b));
  const label = (i) => `${SHORT_MONTHS[i.month - 1]} ${i.year}`;
  const consecutive = months.every((m, k) => k === 0 || monthKey(m) === monthKey(months[k - 1]) + 1);

  const parts = [];
  if (months.length > 2 && consecutive) {
    parts.push(`${label(months[0])} to ${label(months.at(-1))} (${months.length} months)`);
  } else if (months.length > 0) {
    parts.push(months.map(label).join(", "));
  }
  parts.push(...items.filter((i) => i.type === "extra").map((i) => i.description));
  if (p.advanceAmount > 0) parts.push(`Advance: ${money(p.advanceAmount)} added to credit`);
  return parts.join(", ");
};

export const drawMemberReport = async ({ member, payments, summary, currentDueBreakdown }) => {
  const doc = createDoc();
  const bufferPromise = pdfToBuffer(doc);
  const title = "Payment History";

  drawHeader(doc, {
    title,
    facts: [
      ["Membership No", member.membershipNo],
      ["From", fmtDate(summary.periodStart)],
      ["To", fmtDate(summary.periodEnd)],
    ],
  });

  const due = currentDueBreakdown || {};
  drawTwoBlocks(
    doc,
    {
      title: "Member",
      rows: [
        ["Name", member.name],
        ["Membership No", member.membershipNo],
        ["Plot", plotText(member.plots)],
      ],
      labelWidth: 90,
    },
    {
      title: "Your Account Today",
      rows: [
        ["Amount due", bdt(due.totalDue)],
        ["Credit balance", bdt(summary.creditBalance)],
      ],
      labelWidth: 90,
      alignValues: "right",
    },
  );

  // The "Amount due" above must be explained on the same page: a member
  // should never have to call the office to learn what a number is for.
  const unpaidMonthly = due.unpaidMonthlyCharges || [];
  const unpaidExtra = due.unpaidExtraCharges || [];
  if (unpaidMonthly.length + unpaidExtra.length > 0) {
    drawSection(doc, "What You Owe Now");
    drawTable(
      doc,
      [
        { label: "DESCRIPTION", width: 250 },
        { label: "ADDED ON", width: 85 },
        { label: "PAY BY", width: 80 },
        { label: "AMOUNT (BDT)", width: 80, align: "right" },
      ],
      [
        ...unpaidMonthly.map((c) => ({
          cells: [
            `Monthly fee — ${MONTH_NAMES[c.month]} ${c.year}`,
            fmtDate(c.createdAt ?? Date.UTC(c.year, c.month - 1, 1)),
            "-",
            money(c.amount),
          ],
        })),
        ...unpaidExtra.map((c) => ({
          cells: [
            c.purpose ? `${c.label} - ${c.purpose}` : c.label,
            c.createdAt ? fmtDate(c.createdAt) : "-",
            c.dueDate ? fmtDate(c.dueDate) : "-",
            money(c.amount),
          ],
        })),
        { cells: ["Total due", "", "", money(due.totalDue)], total: true },
      ],
    );
  }

  drawSection(doc, "Payments");
  if (payments.length === 0) {
    drawEmpty(doc, "No payments in this period.");
  } else {
    drawTable(
      doc,
      [
        { label: "DATE", width: 64 },
        { label: "RECEIPT NO", width: 96 },
        { label: "PAID BY", width: 66 },
        { label: "FOR", width: 194 },
        { label: "AMOUNT (BDT)", width: 75, align: "right" },
      ],
      [
        ...payments.map((p) => ({
          cells: [fmtDate(p.paidAt), p.receiptNumber || "-", paymentChannelShort(p), forText(p), money(p.amount)],
          note: referenceText(p) || undefined,
        })),
        {
          cells: [
            "Total", "", "",
            plural(summary.paymentCount, "payment"),
            money(summary.totalPaid),
          ],
          total: true,
        },
      ],
    );
  }

  const creditItems = summary.creditAppliedItems || [];
  if (creditItems.length > 0) {
    drawSection(doc, "Monthly Dues Paid from Your Credit");
    drawTable(
      doc,
      [
        { label: "DATE", width: 90 },
        { label: "MONTH", width: 280 },
        { label: "AMOUNT (BDT)", width: 125, align: "right" },
      ],
      [
        ...creditItems.map((item) => ({
          cells: [
            fmtDate(item.date),
            item.month ? `${MONTH_NAMES[item.month]} ${item.year}` : "-",
            money(item.amount),
          ],
        })),
        { cells: ["Total", "", money(summary.creditAppliedTotal)], total: true },
      ],
    );
  }

  drawNotes(doc, [
    "Amounts are in BDT.",
    "\"What You Owe Now\" is your account on the day this file was made, whatever period you chose.",
    "Credit is money you paid in advance. It is used automatically when your next monthly fee is added.",
    due.totalDue > 0 && summary.creditBalance > 0
      ? `Your credit of ${bdt(summary.creditBalance)} is used first when you pay your dues.`
      : null,
    creditItems.length > 0
      ? "Dues paid from credit are not new payments. That money is already counted in the payment where you added it."
      : null,
  ]);

  drawPageFrames(doc, title);
  doc.end();
  return bufferPromise;
};

// ─── Admin: Collection Report ─────────────────────────────────────────────────

export const drawAdminReport = async ({ payments, summary, byChannel = [] }) => {
  const doc = createDoc({ landscape: true });
  const bufferPromise = pdfToBuffer(doc);
  const title = "Collection Report";

  drawHeader(doc, {
    title,
    facts: [
      ["From", fmtDate(summary.periodStart)],
      ["To", fmtDate(summary.periodEnd)],
    ],
  });

  drawSection(doc, "Summary");
  drawSummary(doc, [
    { label: "Payments", value: count(summary.totalPayments) },
    { label: "Members who made a payment", value: count(summary.membersWhoPaid) },
  ], { width: 420 });
  drawSummary(doc, [
    { label: "For monthly dues", value: bdt(summary.totalMonthly), level: 1 },
    { label: "For extra charges", value: bdt(summary.totalExtra), level: 1 },
    { label: "Added to credit", value: bdt(summary.totalAdvance), level: 1 },
    { label: "Total collected", value: bdt(summary.totalCollection), total: true },
  ], { width: 420 });
  if (summary.openingCredit?.total > 0) {
    drawSummary(doc, [
      {
        label: `Opening credit carried over, not cash (${count(summary.openingCredit.members)} members)`,
        value: bdt(summary.openingCredit.total),
      },
    ], { width: 420 });
  }

  // Reconciliation: match each line with the cash book, MFS/bank statement
  // or the SSLCommerz settlement report.
  if (byChannel.length > 0) {
    drawSection(doc, "Collected by Payment Method");
    drawTable(
      doc,
      [
        { label: "PAYMENT METHOD", width: 520 },
        { label: "PAYMENTS", width: 100, align: "right" },
        { label: "AMOUNT (BDT)", width: 132, align: "right" },
      ],
      [
        ...byChannel.map((c) => ({ cells: [c.label, count(c.count), money(c.amount)] })),
        { cells: ["Total", count(summary.totalPayments), money(summary.totalCollection)], total: true },
      ],
    );
  }

  drawSection(doc, "Payments");
  if (payments.length === 0) {
    drawEmpty(doc, "No payments in this period.");
  } else {
    drawTable(
      doc,
      [
        { label: "DATE", width: 62 },
        { label: "RECEIPT NO", width: 92 },
        { label: "MEMBER", width: 150 },
        { label: "PAID BY", width: 82 },
        { label: "REFERENCE", width: 110 },
        { label: "RECEIVED", width: 64, align: "right" },
        { label: "MONTHLY DUES", width: 64, align: "right" },
        { label: "EXTRA CHARGES", width: 64, align: "right" },
        { label: "TO CREDIT", width: 64, align: "right" },
      ],
      [
        ...payments.map((p) => ({
          cells: [
            fmtDate(p.paidAt),
            p.receiptNumber || "-",
            `${p.member?.name || "-"} (${p.member?.membershipNo || "-"})`,
            paymentChannelShort(p),
            paymentReference(p)?.value || "-",
            money(p.amount),
            moneyOrDash(p.monthlyApplied),
            moneyOrDash(p.extraApplied),
            moneyOrDash(p.advanceAmount),
          ],
        })),
        {
          cells: [
            "Total", "", plural(payments.length, "payment"), "", "",
            money(summary.totalCollection),
            moneyOrDash(summary.totalMonthly),
            moneyOrDash(summary.totalExtra),
            moneyOrDash(summary.totalAdvance),
          ],
          total: true,
        },
      ],
    );
  }

  drawNotes(doc, [
    "Amounts are in BDT. Only money actually received in the period is counted.",
    "Received = monthly dues + extra charges + money added to credit.",
    "Dues later paid from a member's credit are not counted again.",
    "Reference is the member's TrxID, bank slip number, office receipt book number, or the online transaction ID.",
  ]);

  drawPageFrames(doc, title);
  doc.end();
  return bufferPromise;
};

// ─── Admin: Member Directory ──────────────────────────────────────────────────

const STATUS_LABEL = { active: "Active members", removed: "Removed members", all: "All members" };

export const drawMemberDirectory = async ({ rows, summary }) => {
  const doc = createDoc({ landscape: true });
  const bufferPromise = pdfToBuffer(doc);
  const title = "Member Directory";

  drawHeader(doc, {
    title,
    facts: [
      ["Showing", STATUS_LABEL[summary.status] || STATUS_LABEL.active],
      ["As of", fmtDate(new Date())],
    ],
  });

  drawSection(doc, "Summary");
  drawSummary(doc, [
    { label: "Members", value: count(summary.totalMembers) },
    { label: "Plots", value: count(summary.totalPlots) },
    { label: "Total plot size", value: String(summary.totalArea) },
  ], { width: 420 });

  drawSection(doc, "Members");
  if (rows.length === 0) {
    drawEmpty(doc, "No members found.");
  } else {
    drawTable(
      doc,
      [
        { label: "MEMBERSHIP NO", width: 84 },
        { label: "NAME", width: 131 },
        { label: "PHONE", width: 92 },
        { label: "EMAIL", width: 150 },
        { label: "DESIGNATION", width: 110 },
        { label: "PLOTS", width: 125 },
        { label: "PLOT SIZE", width: 60, align: "right" },
      ],
      [
        ...rows.map((r) => ({
          cells: [
            r.membershipNo,
            r.status === "removed" ? `${r.name} (removed)` : r.name,
            phoneText(r.phone),
            r.email || "-",
            r.designation || "-",
            plotText(r.plots, "\n"),
            String(r.totalArea),
          ],
        })),
        {
          cells: [
            "Total", plural(rows.length, "member"), "", "", "",
            plural(summary.totalPlots, "plot"), String(summary.totalArea),
          ],
          total: true,
        },
      ],
    );
  }

  drawPageFrames(doc, title);
  doc.end();
  return bufferPromise;
};

// ─── Admin: Outstanding Dues ──────────────────────────────────────────────────

export const drawOutstandingReport = async ({ rows, summary }) => {
  const doc = createDoc({ landscape: true });
  const bufferPromise = pdfToBuffer(doc);
  const title = "Outstanding Dues";

  drawHeader(doc, {
    title,
    facts: [
      ["Showing", "Active members"],
      ["As of", fmtDate(new Date())],
    ],
  });

  drawSection(doc, "Summary");
  drawSummary(doc, [
    { label: "Members with dues", value: count(summary.membersWithDues) },
  ], { width: 420 });
  drawSummary(doc, [
    { label: "Monthly dues", value: bdt(summary.totalMonthly), level: 1 },
    { label: "Extra charges", value: bdt(summary.totalExtra), level: 1 },
    { label: "Total outstanding", value: bdt(summary.totalOutstanding), total: true },
  ], { width: 420 });

  drawSection(doc, "Members");
  if (rows.length === 0) {
    drawEmpty(doc, "No member has outstanding dues.");
  } else {
    drawTable(
      doc,
      [
        { label: "#", width: 26, align: "right" },
        { label: "MEMBERSHIP NO", width: 72 },
        { label: "NAME", width: 160 },
        { label: "PHONE", width: 92 },
        { label: "UNPAID MONTHS", width: 62, align: "right" },
        { label: "DUE SINCE", width: 66 },
        { label: "MONTHLY DUES", width: 70, align: "right" },
        { label: "EXTRA CHARGES", width: 70, align: "right" },
        { label: "TOTAL DUE", width: 72, align: "right" },
        { label: "CREDIT BALANCE", width: 62, align: "right" },
      ],
      [
        ...rows.map((r, i) => ({
          cells: [
            String(i + 1),
            r.membershipNo,
            r.name,
            phoneText(r.phone),
            r.unpaidMonths ? String(r.unpaidMonths) : "-",
            r.oldestUnpaid ? `${SHORT_MONTHS[r.oldestUnpaid.month - 1]} ${r.oldestUnpaid.year}` : "-",
            moneyOrDash(r.monthlyDue),
            moneyOrDash(r.extraDue),
            money(r.totalDue),
            moneyOrDash(r.creditBalance),
          ],
        })),
        {
          cells: [
            "", "Total", plural(rows.length, "member"), "", "", "",
            moneyOrDash(summary.totalMonthly),
            moneyOrDash(summary.totalExtra),
            money(summary.totalOutstanding),
            "",
          ],
          total: true,
        },
      ],
    );
  }

  drawNotes(doc, [
    "Amounts are in BDT.",
    "Due since is the oldest unpaid month.",
    "Credit balance is shown for information. It is not subtracted from the dues; it is used automatically when the next monthly fee is billed.",
  ]);

  drawPageFrames(doc, title);
  doc.end();
  return bufferPromise;
};

// ─── Admin: Member Account Statement ──────────────────────────────────────────
// Read like a bank passbook: one amount per line, then the two balances
// after that line. Due and credit stay separate (credit is never netted
// against dues), and only real payments count as money received.

export const drawStatement = async ({ member, rows, summary }) => {
  const doc = createDoc();
  const bufferPromise = pdfToBuffer(doc);
  const title = "Account Statement";

  drawHeader(doc, {
    title,
    facts: [
      ["Membership No", member.membershipNo],
      ["From", fmtDate(summary.periodStart)],
      ["To", fmtDate(summary.periodEnd)],
    ],
  });

  drawSection(doc, "Member");
  doc.y = drawFieldList(doc, [
    ["Name", member.name],
    ["Membership No", member.membershipNo],
    ["Phone", phoneText(member.phone)],
    ["Plot", plotText(member.plots)],
  ]) + 6;

  drawTwoBlocks(
    doc,
    {
      title: "Balance",
      rows: [
        ["Due at start", bdt(summary.openingDue)],
        ["Due at end", bdt(summary.closingDue)],
        ["Credit at start", bdt(summary.openingCredit)],
        ["Credit at end", bdt(summary.closingCredit)],
      ],
      labelWidth: 100,
      alignValues: "right",
    },
    {
      title: "This Period",
      rows: [
        ["New charges", bdt(summary.charges)],
        ["Money received", bdt(summary.cash)],
        ["Paid from credit", bdt(summary.creditUsed)],
      ],
      labelWidth: 100,
      alignValues: "right",
    },
  );

  // Charge and Paid are separate columns, like Withdrawal / Deposit in a
  // bank passbook. Paid holds real money only, so its total equals
  // "Money received". A month paid from credit moves no money: its amount
  // is written in the description and the balances show the effect.
  drawSection(doc, "Transactions");
  drawTable(
    doc,
    [
      { label: "DATE", width: 62 },
      { label: "DESCRIPTION", width: 183 },
      { label: "CHARGE", width: 62, align: "right" },
      { label: "PAID", width: 62, align: "right" },
      { label: "DUE", width: 63, align: "right" },
      { label: "CREDIT", width: 63, align: "right" },
    ],
    [
      {
        cells: [fmtDate(summary.periodStart), "Balance at start", "", "",
          money(summary.openingDue), money(summary.openingCredit)],
        bold: true,
      },
      ...rows.map((r) => ({
        cells: [
          fmtDate(r.date),
          r.creditUsed ? `${r.description} (${money(r.creditUsed)})` : r.description,
          moneyOrDash(r.charge),
          moneyOrDash(r.cash),
          money(r.due),
          money(r.creditBalance),
        ],
        note: r.note,
      })),
      {
        cells: [fmtDate(summary.periodEnd), "Total / balance at end",
          money(summary.charges), money(summary.cash),
          money(summary.closingDue), money(summary.closingCredit)],
        total: true,
      },
    ],
  );

  const rec = summary.reconciliation;
  drawNotes(doc, [
    "Amounts are in BDT. Due and Credit show the balance after each line.",
    "Charge is a new bill. It adds to Due.",
    "Paid is money received. It lowers Due; any extra money goes to Credit.",
    summary.creditUsed > 0
      ? "\"Paid from credit\" uses money paid earlier, so nothing is written under Paid. It lowers both Due and Credit."
      : null,
    rows.length === 0 ? "No activity in this period." : null,
    rec?.checked && rec.ok ? "The closing balance matches the member's account at the time of printing." : null,
    rec?.checked && !rec.ok
      ? `WARNING: the closing balance does not match the member's account (due ${rec.dueDifference}, credit ${rec.creditDifference}). Do not issue this statement. Contact the system administrator.`
      : null,
  ]);

  drawPageFrames(doc, title);
  doc.end();
  return bufferPromise;
};
