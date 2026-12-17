// server/services/csvService.js
// CSV exports. One row = one payment / member / ledger line, so totals in a
// spreadsheet are always correct. Text cells are protected against formula injection.

import { Parser as Json2csvParser } from "json2csv";
import {
  paymentChannelLabel,
  paymentMethodText,
  paymentReference,
  methodLabel,
  providerLabel,
} from "../utils/paymentChannel.js";

// Built once (a formatter per row made big exports several times slower).
const DATE_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" });
const DATE_TIME_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const fmtDate = (d) => (d ? DATE_FMT.format(new Date(d)) : "");  // "2026-12-01"



const fmtDateTime = (d) => {
  if (!d) return "";
  const p = Object.fromEntries(
    DATE_TIME_FMT
      .formatToParts(new Date(d))
      .filter((x) => x.type !== "literal")
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};  // "2026-12-01 07:05"

// A cell starting with = + - @ is executed as a formula by Excel/Sheets.
const safeText = (value) => {
  const s = String(value ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

// Excel turns digit-only text into a number: "0001" → 1, "+8801712345678"
// → 8.80171E+12, a 16+ digit reference loses its last digits. Such values
// are written as ="…" so Excel keeps them as text, exactly as stored.
// Only pure digits (and a leading +) get this, so it can never carry a formula.
const textCell = (value) => {
  const s = String(value ?? "");
  return /^\+?\d+$/.test(s) && (/^[0+]/.test(s) || s.length > 15) ? `="${s}"` : safeText(s);
};

const toCsv = (fields, rows) =>
  rows.length === 0 ? fields.join(",") : new Json2csvParser({ fields }).parse(rows);

// ─── Member's own payment history ─────────────────────────────────────────────

// Reference = what the member can match: bKash TrxID, deposit slip, office
// receipt-book number, or the gateway transaction ID for online payments.
export const generateMemberCsv = ({ payments = [] }) => {
  const fields = [
    "Payment Date", "Receipt No", "Payment Method", "Reference", "Payment Received (BDT)",
    "Applied to Monthly Dues (BDT)", "Applied to Extra Charges (BDT)",
    "Added to Advance Credit (BDT)", "Covers",
  ];
  const rows = payments.map((p) => ({
    "Payment Date": fmtDate(p.paidAt),
    "Receipt No": p.receiptNumber || "",
    "Payment Method": paymentMethodText(p),
    Reference: textCell(paymentReference(p)?.value),
    "Payment Received (BDT)": p.amount,
    "Applied to Monthly Dues (BDT)": p.monthlyApplied || 0,
    "Applied to Extra Charges (BDT)": p.extraApplied || 0,
    "Added to Advance Credit (BDT)": p.advanceAmount || 0,
    Covers: safeText(p.covers),
  }));
  return toCsv(fields, rows);
};

// ─── Collection & Payments ────────────────────────────────────────────────────

export const generateAdminCsv = ({ payments = [] }) => {
  const fields = [
    "Payment Date", "Paid At (Dhaka time)", "Receipt No", "Transaction ID", "Membership No", "Member Name",
    "Payment Received (BDT)", "Applied to Monthly Dues (BDT)",
    "Applied to Extra Charges (BDT)", "Added to Advance Credit (BDT)",
    "Source", "Method", "Provider", "Reference", "Sender / Account", "Money Received On",
    "Recorded By", "Approved By", "Channel",
  ];
  const rows = payments.map((p) => ({
    "Payment Date": fmtDate(p.paidAt),
    "Paid At (Dhaka time)": fmtDateTime(p.paidAt),
    "Receipt No": p.receiptNumber || "",
    "Transaction ID": safeText(p.transactionId),
    "Membership No": textCell(p.member?.membershipNo),
    "Member Name": safeText(p.member?.name),
    "Payment Received (BDT)": p.amount,
    "Applied to Monthly Dues (BDT)": p.monthlyApplied || 0,
    "Applied to Extra Charges (BDT)": p.extraApplied || 0,
    "Added to Advance Credit (BDT)": p.advanceAmount || 0,
    // One row per payment; channel columns let the office pivot totals per
    // source / method / provider for reconciliation.
    Source: p.gateway === "manual" ? "Offline" : "Online",
    Method: methodLabel(p.method),
    Provider: safeText(providerLabel(p.provider)),
    Reference: textCell(p.externalRef ?? p.receiptBookNo),
    "Sender / Account": textCell(p.payerAccount),
    "Money Received On": fmtDate(p.receivedAt),
    "Recorded By": safeText(p.recordedByName),
    "Approved By": safeText(p.approvedByName),
    Channel: paymentChannelLabel(p),
  }));
  return toCsv(fields, rows);
};

// ─── Member Directory ─────────────────────────────────────────────────────────

export const generateDirectoryCsv = ({ rows = [] }) => {
  const fields = [
    "Membership No", "Name", "Phone", "Email", "Designation", "Status",
    "Plots", "Total Plot Size", "Plot Details", "Registered",
  ];
  return toCsv(
    fields,
    rows.map((r) => ({
      "Membership No": textCell(r.membershipNo),
      Name: safeText(r.name),
      Phone: textCell(r.phone),
      Email: safeText(r.email),
      Designation: safeText(r.designation),
      Status: r.status === "removed" ? "Removed" : "Active",
      Plots: r.plotCount,
      "Total Plot Size": r.totalArea,
      "Plot Details": safeText(r.plotsLabel),
      Registered: fmtDate(r.registeredAt),
    })),
  );
};

// ─── Outstanding Dues ─────────────────────────────────────────────────────────

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const generateOutstandingCsv = ({ rows = [] }) => {
  const fields = [
    "Membership No", "Member Name", "Phone", "Monthly Due (BDT)", "Extra Due (BDT)",
    "Total Due (BDT)", "Unpaid Months", "Oldest Due Month", "Credit Balance (BDT)",
  ];
  return toCsv(
    fields,
    rows.map((r) => ({
      "Membership No": textCell(r.membershipNo),
      "Member Name": safeText(r.name),
      Phone: textCell(r.phone),
      "Monthly Due (BDT)": r.monthlyDue,
      "Extra Due (BDT)": r.extraDue,
      "Total Due (BDT)": r.totalDue,
      "Unpaid Months": r.unpaidMonths,
      "Oldest Due Month": r.oldestUnpaid ? `${MONTHS[r.oldestUnpaid.month]} ${r.oldestUnpaid.year}` : "",
      "Credit Balance (BDT)": r.creditBalance,
    })),
  );
};

// ─── Member Statement ─────────────────────────────────────────────────────────

export const generateStatementCsv = ({ rows = [], summary }) => {
  const fields = [
    "Date", "Description", "Charge (BDT)", "Cash Received (BDT)",
    "Credit Used (BDT)", "Due (BDT)", "Credit Balance (BDT)",
  ];
  const ledger = [
    {
      Date: fmtDate(summary.periodStart),
      Description: "Balance at start",
      "Charge (BDT)": "", "Cash Received (BDT)": "", "Credit Used (BDT)": "",
      "Due (BDT)": summary.openingDue,
      "Credit Balance (BDT)": summary.openingCredit,
    },
    ...rows.map((r) => ({
      Date: fmtDate(r.date),
      Description: safeText(r.description),
      "Charge (BDT)": r.charge || "",
      "Cash Received (BDT)": r.cash || "",
      "Credit Used (BDT)": r.creditUsed || "",
      "Due (BDT)": r.due,
      "Credit Balance (BDT)": r.creditBalance,
    })),
  ];
  return toCsv(fields, ledger);
};