// server/services/emailService.js
//
// Single email provider: Resend.
// Every outbound email in the system goes through this file.
// Nothing else sends email — nodemailer is removed entirely.
//
// Public API:
//   sendPaymentConfirmationEmail({ to, name, amount, receiptNumber,
//                                  paidAt, allocations, remainingDue })
//   sendDueReminderEmail({ to, name, totalDue, totalMonthlyDue,
//                          totalExtraDue, unpaidMonths, unpaidCharges })
//   sendContactMessageEmail({ name, email, subject, message })
//   (Notices are NOT emailed: in-app notification only — owner decision
//    2026-12-05. A notice to ~550 members would use 5 days of Resend Free.)
//
// All functions return a Promise.
// Callers that are non-critical (confirmation, reminder) use .catch()
// or try/catch so email failure never breaks the payment flow.
//
// CHANGE (this pass): sendPaymentConfirmationEmail now takes `allocations`
// (the PaymentAllocation records from allocatePayment()) instead of raw
// monthlyIds/extraIds. This fixes a real bug: for a partial payment on a
// partialPaymentAllowed charge, re-querying the charge document's current
// `amount` field after allocation returns the REMAINING balance, not what
// was actually paid in this transaction — which showed the wrong number
// on the receipt. Allocation records always hold the exact amount
// attributed to that charge in that specific payment, so they're the
// correct source of truth for a receipt breakdown.
//
// CHANGE (email audit, FIX-E02 + RISK-E07): sendEmail now throws errors that
// carry `transient` (true = may heal by itself, retry later), `resendName`
// and `statusCode`, so the queue can retry outages without burning the item.
// In production it refuses to send while RESEND_API_KEY, FROM_EMAIL or
// FRONTEND_URL is missing (no mail from example.com, no dead links).
//
// Also added `remainingDue` — the member's total outstanding balance
// AFTER this payment. This lets the email say "fully cleared" only when
// that's actually true, and show a clear remaining-balance line
// otherwise, instead of always claiming "dues are cleared."
//
// CHANGE (FIX-E01): the four queue-driven senders (payment confirmation,
// credit shortfall, credit applied, due reminder) accept an optional
// `idempotencyKey` (the email queue item's _id). sendEmail() forwards it to
// Resend as the Idempotency-Key header, so a retry of the SAME queued email
// (after a crash or a failed "mark sent" DB write) is not delivered twice.
// Notice and contact emails do not use it (unchanged behaviour).
//
// Internal architecture:
//   sendEmail()     — single Resend API call, throws on error
//   emailLayout()   — shared HTML wrapper for all emails
//   Each public function builds its own bodyContent and calls sendEmail()

import { createHash } from "node:crypto";
import { Resend } from "resend";
import { getDhakaDateParts } from "../utils/dateTime.js";
import { groupMonthRows } from "../utils/monthGroups.js";

// ─── Config ───────────────────────────────────────────────────────────────────

const resend = new Resend(process.env.RESEND_API_KEY);
const FROM = process.env.FROM_EMAIL
  ? `GOHS <${process.env.FROM_EMAIL}>`
  : "GOHS <noreply@gohs.example.com>";  // "billing@gohs.org" → FROM = "GOHS <billing@gohs.org>"
const FRONTEND = process.env.FRONTEND_URL || "https://yourdomain.com";
const IS_PRODUCTION = process.env.NODE_ENV === "production";

// The placeholders above are for local development only. In production a
// missing FROM_EMAIL makes Resend reject every email (unverified domain) and a
// missing FRONTEND_URL puts dead links in every email. We refuse to send and
// mark the error TRANSIENT, so queued emails wait (up to ~23 h) until the env
// is fixed instead of being failed or sent with broken content.
const MISSING_PRODUCTION_CONFIG = [
  ["RESEND_API_KEY", process.env.RESEND_API_KEY],
  ["FROM_EMAIL", process.env.FROM_EMAIL],
  ["FRONTEND_URL", process.env.FRONTEND_URL],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);

if (IS_PRODUCTION && MISSING_PRODUCTION_CONFIG.length > 0) {
  console.error(
    `[Email] Missing env in production: ${MISSING_PRODUCTION_CONFIG.join(", ")}. ` +
      `No email will be sent until this is fixed.`,
  );
}

// ─── Error classification (FIX-E02) ──────────────────────────────────────────
// The queue dispatcher needs to know whether a failure can heal by itself.
//   transient  -> network, Resend 5xx, rate/quota limits, a concurrent request
//                 with the same idempotency key, missing config. Retry later.
//   permanent  -> bad address, invalid request, rejected key... Retrying the
//                 same request cannot succeed.
const TRANSIENT_RESEND_ERRORS = new Set([
  "application_error", // the SDK's name for "request could not be made" (network)
  "internal_server_error",
  "rate_limit_exceeded",
  "daily_quota_exceeded",
  "monthly_quota_exceeded",
  "concurrent_idempotent_requests",
]);

const emailError = (message, { name = "email_error", statusCode = null, transient }) => {
  const error = new Error(message);
  error.resendName = name;
  error.statusCode = statusCode;
  error.transient =
    transient ??
    (TRANSIENT_RESEND_ERRORS.has(name) ||
      statusCode === null ||
      statusCode === 429 ||
      statusCode >= 500);
  return error;
};
const SOCIETY = "Government Officers' Housing Scheme";
const MONTH_NAMES = [
  "",
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// ─── Internal helpers ─────────────────────────────────────────────────────────

const fmt = (n) => Number(n).toLocaleString(); // fmt(4500) → "4,500"
const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Dhaka",
  });  // fmtDate("2026-12-01T01:05:00.000Z") → "1 December 2026"

// Resend remembers an Idempotency-Key for 24 hours and rejects (409) the same
// key if it arrives with a DIFFERENT request body. A due-reminder is rebuilt
// from live balances on every attempt, and every email footer shows the
// current year, so the body can legitimately change between two attempts.
// Appending a short hash of what is actually being sent means:
//   same queued email + same content  -> same key -> Resend delivers once
//   same queued email + changed body  -> new key   -> no 409 dead-end
// The queue item id keeps keys unique per queued email.
const buildIdempotencyKey = (baseKey, { to, subject, html }) => {
  const contentHash = createHash("sha256")
    .update(JSON.stringify([to, subject, html]))
    .digest("hex")
    .slice(0, 16);
  return `${baseKey}-${contentHash}`;
};

/**
 * Core send function. All public functions call this.
 * Skips silently if RESEND_API_KEY is not configured (dev without email).
 * Throws on Resend API errors so callers can decide how to handle
 * (e.g. approvePayment catches this and reports emailSent: false, rather
 * than letting a failed email block a payment confirmation that has
 * already succeeded).
 *
 * `idempotencyKey` (optional): stable id of the logical email (the queue
 * item _id). See buildIdempotencyKey above.
 */
const sendEmail = async ({ to, subject, html, replyTo, idempotencyKey }) => {
  if (IS_PRODUCTION && MISSING_PRODUCTION_CONFIG.length > 0) {
    throw emailError(
      `Email not sent: missing ${MISSING_PRODUCTION_CONFIG.join(", ")}`,
      { name: "missing_config", transient: true },
    );
  }

  if (!process.env.RESEND_API_KEY) {
    console.warn(`[Email] RESEND_API_KEY not set, skipped email to ${to}`);
    return { skipped: true };
  }

  const payload = {
    from: FROM,
    to: Array.isArray(to) ? to : [to],
    subject,
    html,
    ...(replyTo ? { replyTo } : {}),
  };

  const result = await resend.emails.send(
    payload,
    idempotencyKey
      ? {
          idempotencyKey: buildIdempotencyKey(String(idempotencyKey), {
            to: payload.to,
            subject,
            html,
          }),
        }
      : undefined,
  );

  if (result.error) {
    throw emailError(`Resend error: ${result.error.message}`, {
      name: result.error.name,
      statusCode: result.error.statusCode,
    });
  }

  if (!result.data?.id) {
    // Accepted status but no id: we cannot prove delivery. Retrying with the
    // same idempotency key is safe, so treat it as transient.
    throw emailError("Resend did not return an email message ID.", {
      name: "missing_message_id",
      transient: true,
    });
  }

  return result;
};

/**
 * Shared HTML layout wrapper.
 * All emails use this so they have a consistent branded appearance.
 * Inline styles only — email clients strip external/head CSS.
 */
const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const emailLayout = ({ title, preheader, bodyContent }) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1.0"/>
  <title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:#f6f7f9;
             font-family:'Segoe UI',Arial,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;
              color:#f6f7f9;font-size:1px;">
    ${esc(preheader)}&nbsp;‌&nbsp;‌&nbsp;‌&nbsp;‌
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
             style="max-width:560px;">
        <tr>
          <td style="padding:0 0 14px;font-size:12px;font-weight:600;
                     letter-spacing:0.4px;color:#6b7280;text-transform:uppercase;">
            ${SOCIETY}
          </td>
        </tr>
        <tr>
          <td style="background:#ffffff;border:1px solid #e5e7eb;
                     border-radius:8px;padding:32px;">
            <h1 style="margin:0 0 20px;font-size:20px;font-weight:600;color:#111827;">
              ${esc(title)}
            </h1>
            ${bodyContent}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 0;text-align:center;font-size:12px;
                     line-height:1.6;color:#9ca3af;">
            © ${getDhakaDateParts().year} ${SOCIETY}<br/>
            This is an automated message — please do not reply directly.
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
`;

// ─── Public functions ─────────────────────────────────────────────────────────

/**
 * sendPaymentConfirmationEmail
 * Sent after an admin confirms a gateway-verified payment.
 *
 * @param {Array} allocations   — PaymentAllocation records returned by
 *                                allocatePayment(): [{ chargeType, chargeId, amount }]
 *                                `amount` here is the exact amount attributed
 *                                to that charge in THIS payment — always
 *                                correct, unlike re-reading the charge's
 *                                current `amount` field, which can be a
 *                                post-payment remaining balance for a
 *                                partial-payment charge.
 * @param {number} remainingDue — member's total outstanding balance across
 *                                their whole account AFTER this payment.
 *                                Drives whether the email says "fully
 *                                cleared" or shows a remaining-balance line.
 *
 * Called from: adminPaymentController.approvePayment — the only call site.
 */

// ─── Statement building blocks (payment / credit emails) ─────────────────────

const money = (n) => `৳${fmt(n)}`;

const lineRow = ({ label, detail, amount, bold = false }) => `
  <tr>
    <td style="padding:10px 0;border-bottom:1px solid #eef0f3;font-size:14px;
               color:#111827;line-height:1.5;${bold ? "font-weight:700;" : ""}">
      ${esc(label)}
      ${detail ? `<br/><span style="font-size:12px;font-weight:400;color:#9ca3af;">${esc(detail)}</span>` : ""}
    </td>
    <td style="padding:10px 0;border-bottom:1px solid #eef0f3;font-size:14px;
               color:#111827;text-align:right;white-space:nowrap;
               ${bold ? "font-weight:700;" : ""}">
      ${money(amount)}
    </td>
  </tr>`;

const statementSection = (heading, rowsHtml) => `
  <p style="margin:24px 0 2px;font-size:11px;font-weight:600;color:#9ca3af;
            text-transform:uppercase;letter-spacing:0.5px;">${heading}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
         style="border-collapse:collapse;">${rowsHtml}</table>`;

const noteParagraph = (text) =>
  `<p style="margin:10px 0 0;font-size:12px;line-height:1.6;color:#6b7280;">${text}</p>`;

const dashboardButton = () => `
  <div style="margin-top:28px;">
    <a href="${FRONTEND}/dashboard"
       style="display:inline-block;background:#064e3b;color:#ffffff;
              padding:12px 28px;border-radius:6px;font-size:14px;
              font-weight:600;text-decoration:none;">
      View dashboard
    </a>
  </div>`;

/**
 * sendPaymentConfirmationEmail
 * Called by the dispatcher with the queue payload { name, statement }
 * (statement built by paymentStatementService.buildPaymentStatement).
 *
 * Three separate things are shown, never mixed:
 *   THIS PAYMENT       cash received = applied to charges + added to credit
 *   CREDIT APPLIED     earlier credit that cleared a month (not new cash)
 *   ACCOUNT AFTER      credit balance and what is still owed
 */
const CONFIRMATION_COPY = {
  standard: { title: "Payment confirmed", subject: "Payment Confirmed" },
  advance: {
    title: "Advance payment confirmed",
    subject: "Advance Payment Confirmed",
  },
  completion: {
    title: "Monthly fee completed",
    subject: "Monthly Fee Completed",
  },
};

export const sendPaymentConfirmationEmail = async ({
  to,
  name,
  statement,
  idempotencyKey,
}) => {
  if (!statement) {
    throw new Error("Payment confirmation email requires a statement payload");
  }

  const {
    kind = "standard",
    amount,
    receiptNumber,
    paidAt,
    applied = [],
    addedToCredit = 0,
    creditUsed = [],
    creditBefore = 0,
    creditBalance,
    monthlyDue,
    extraDue,
    totalDue,
  } = statement;

  const copy = CONFIRMATION_COPY[kind] ?? CONFIRMATION_COPY.standard;
  const creditUsedTotal = creditUsed.reduce((s, c) => s + c.amount, 0);

  let middle;
  let intro = `We have received your payment of <strong style="color:#111827;">${money(amount)}</strong> on ${fmtDate(paidAt)}.`;

  if (kind === "completion") {
    // Fee 400 = earlier credit 300 + this payment 100.
    const fromEarlier = Math.min(creditBefore, creditUsedTotal);
    const fromPayment = creditUsedTotal - fromEarlier;

    intro += ` It completes your ${creditUsed.map((c) => esc(c.label)).join(", ")} monthly fee.`;

    middle =
      statementSection(
        "This payment",
        lineRow({ label: "Payment received", amount, bold: true }),
      ) +
      statementSection(
        "Monthly fee",
        [
          ...creditUsed.map((c) =>
            lineRow({
              label: `Monthly maintenance — ${c.label}`,
              amount: c.amount,
            }),
          ),
          lineRow({
            label: "Monthly fee settled",
            amount: creditUsedTotal,
            bold: true,
          }),
        ].join(""),
      ) +
      statementSection(
        "How it was paid",
        [
          lineRow({ label: "From your earlier credit", amount: fromEarlier }),
          lineRow({ label: "From this payment", amount: fromPayment }),
          lineRow({
            label: "Credit remaining",
            amount: creditBalance ?? 0,
            bold: true,
          }),
        ].join(""),
      );
  } else {
    if (kind === "advance") {
      intro += " The full amount has been added to your credit balance.";
    }

    const paymentRows = [
      ...applied.map((a) =>
        lineRow({ label: a.label, detail: a.detail, amount: a.amount }),
      ),
      ...(addedToCredit > 0
        ? [lineRow({ label: "Added to credit balance", amount: addedToCredit })]
        : []),
      lineRow({ label: "Total received", amount, bold: true }),
    ].join("");

    middle =
      statementSection("This payment", paymentRows) +
      (creditUsed.length > 0
        ? statementSection(
            "Credit applied",
            [
              ...creditUsed.map((c) =>
                lineRow({
                  label: `Monthly maintenance — ${c.label}`,
                  amount: c.amount,
                }),
              ),
              lineRow({
                label: "Total credit applied",
                amount: creditUsedTotal,
                bold: true,
              }),
            ].join(""),
          ) +
          noteParagraph(
            "Paid from money you deposited earlier. This is not a new payment.",
          )
        : "");
  }

  const hasAccount = creditBalance !== undefined && totalDue !== undefined;
  const accountSection = hasAccount
    ? statementSection(
        "Account after this payment",
        [
          lineRow({ label: "Credit balance", amount: creditBalance }),
          lineRow({ label: "Monthly dues outstanding", amount: monthlyDue }),
          lineRow({ label: "Extra charges outstanding", amount: extraDue }),
          lineRow({ label: "Total outstanding", amount: totalDue, bold: true }),
        ].join(""),
      )
    : "";

  const closing = !hasAccount
    ? ""
    : totalDue > 0
      ? noteParagraph(
          "You still have dues outstanding. You can pay them from your dashboard.",
        )
      : creditBalance > 0
        ? noteParagraph(
            "Your credit balance is applied automatically when your next monthly fee is billed.",
          )
        : noteParagraph(
            kind === "completion"
              ? "Your monthly fee is fully paid. You can now pay ahead for future months from your dashboard."
              : "Your dues are fully paid.",
          );

  const bodyContent = `
    <p style="margin:0 0 6px;font-size:15px;color:#111827;">Dear ${esc(name)},</p>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#4b5563;">
      ${intro}
      Receipt <span style="font-family:monospace;color:#111827;">${esc(receiptNumber)}</span>.
    </p>
    ${middle}
    ${accountSection}
    ${closing}
    ${dashboardButton()}
  `;

  return sendEmail({
    to,
    subject: `${copy.subject} — Receipt ${receiptNumber}`,
    html: emailLayout({
      title: copy.title,
      preheader: `${money(amount)} received · Receipt ${receiptNumber}`,
      bodyContent,
    }),
    idempotencyKey,
  });
};

export const sendAdvancePaymentConfirmationEmail = sendPaymentConfirmationEmail;

/**
 * sendCreditShortfallEmail
 * Sent when a fee increase leaves a member's credit below the new monthly fee.
 * ACTION REQUIRED: the member must pay the remaining amount.
 */
export const sendCreditShortfallEmail = async ({
  to,
  name,
  month,
  year,
  feeAmount,
  creditBalance,
  amount,
  idempotencyKey,
}) => {
  const label = `${MONTH_NAMES[month]} ${year}`;

  const bodyContent = `
    <p style="margin:0 0 6px;font-size:15px;color:#111827;">Dear ${esc(name)},</p>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#4b5563;">
      Your ${label} monthly fee is <strong style="color:#111827;">${money(feeAmount)}</strong>,
      which is more than the credit you hold. Please pay the remaining
      <strong style="color:#111827;">${money(amount)}</strong> to settle this month.
    </p>
    ${statementSection(
      label,
      [
        lineRow({ label: "Monthly maintenance fee", amount: feeAmount }),
        lineRow({ label: "Your credit balance", amount: creditBalance }),
        lineRow({ label: "Remaining to pay", amount, bold: true }),
      ].join(""),
    )}
    ${noteParagraph(
      "Your credit is held unchanged and is used together with your payment. " +
        "Advance payments for later months open once this month is settled.",
    )}
    <div style="margin-top:28px;">
      <a href="${FRONTEND}/dashboard"
         style="display:inline-block;background:#064e3b;color:#ffffff;padding:12px 28px;
                border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
        Pay ${money(amount)}
      </a>
    </div>
  `;

  return sendEmail({
    to,
    subject: `Action required: ${money(amount)} remaining for ${label}`,
    html: emailLayout({
      title: "Action required: complete your monthly payment",
      preheader: `${money(amount)} remaining for ${label}`,
      bodyContent,
    }),
    idempotencyKey,
  });
};

/**
 * sendCreditAppliedEmail
 * Sent when the monthly cron clears a new month from the member's credit.
 * There is no new payment, so this is NOT a payment confirmation.
 */
export const sendCreditAppliedEmail = async ({
  to,
  name,
  month,
  year,
  amount,
  creditAfter,
  idempotencyKey,
}) => {
  const label = `${MONTH_NAMES[month]} ${year}`;

  const bodyContent = `
    <p style="margin:0 0 6px;font-size:15px;color:#111827;">Dear ${esc(name)},</p>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#4b5563;">
      Your ${label} monthly maintenance fee has been paid automatically from
      your credit balance. No payment is needed for this month.
    </p>
    ${statementSection(
      "Monthly fee",
      [
        lineRow({ label: `Monthly maintenance — ${label}`, amount }),
        lineRow({ label: "Paid from credit balance", amount }),
        lineRow({ label: "Amount to pay", amount: 0, bold: true }),
      ].join(""),
    )}
    ${statementSection(
      "Your credit balance",
      lineRow({ label: "Credit remaining", amount: creditAfter, bold: true }),
    )}
    ${dashboardButton()}
  `;

  return sendEmail({
    to,
    subject: `${label} fee paid from your credit`,
    html: emailLayout({
      title: "Monthly fee paid from credit",
      preheader: `${label} · ${money(amount)} paid from credit · ${money(creditAfter)} remaining`,
      bodyContent,
    }),
    idempotencyKey,
  });
};

/**
 * sendDueReminderEmail
 * Sent once a month, 9 days before month-end, to members with outstanding dues.
 * Called via the email queue dispatcher (server/jobs/paymentJobs.js).
 * Amounts come from live unpaid-charge queries.
 */
export const sendDueReminderEmail = async ({
  to,
  name,
  totalDue,
  totalMonthlyDue,
  totalExtraDue,
  unpaidMonths = [],
  unpaidCharges = [],
  creditBalance = 0,
  creditShortfall = 0,
  idempotencyKey,
}) => {
  // Same minimal statement style as the receipt emails (project rule:
  // plain white card, description/amount rows, no emoji, no alarm colours).
  const { month: thisMonth, year: thisYear } = getDhakaDateParts();
  const monthEnd = `${MONTH_NAMES[thisMonth]} ${thisYear}`;

  const monthlySection =
    unpaidMonths.length > 0
      ? statementSection(
          "Monthly fees",
          [
            // Consecutive months at the same fee on one line (138 months → 2 lines).
            ...groupMonthRows(unpaidMonths).map((g) =>
              lineRow({
                label: `Monthly maintenance — ${g.label}`,
                amount: g.amount,
              }),
            ),
            lineRow({ label: "Monthly fees total", amount: totalMonthlyDue, bold: true }),
          ].join(""),
        )
      : "";

  const extraSection =
    unpaidCharges.length > 0
      ? statementSection(
          "Extra charges",
          [
            ...unpaidCharges.map((c) =>
              lineRow({ label: c.label, detail: c.purpose, amount: c.amount }),
            ),
            lineRow({ label: "Extra charges total", amount: totalExtraDue, bold: true }),
          ].join(""),
        )
      : "";

  // Must match the payment rules: credit is used first and only clears a
  // whole month, so with a shortfall the member pays just the difference.
  const oldest = unpaidMonths[0];
  const creditNote =
    creditBalance <= 0
      ? ""
      : creditShortfall > 0 && oldest
        ? noteParagraph(
            `You have ${money(creditBalance)} in credit. It is used first for ` +
              `${MONTH_NAMES[oldest.month]} ${oldest.year}: pay only the remaining ` +
              `${money(creditShortfall)} for that month.`,
          )
        : noteParagraph(
            `You have ${money(creditBalance)} in credit. Credit is used for monthly fees only, not for extra charges.`,
          );

  const bodyContent = `
    <p style="margin:0 0 6px;font-size:15px;color:#111827;">Dear ${esc(name)},</p>
    <p style="margin:0;font-size:14px;line-height:1.7;color:#4b5563;">
      You have <strong style="color:#111827;">${money(totalDue)}</strong> outstanding.
      Please pay it by the end of ${monthEnd}.
    </p>
    ${monthlySection}
    ${extraSection}
    ${statementSection(
      "Summary",
      lineRow({ label: "Total outstanding", amount: totalDue, bold: true }),
    )}
    ${creditNote}
    ${noteParagraph(
      "You receive this reminder once a month while dues remain outstanding. " +
        "If you have already paid, please ignore it.",
    )}
    ${dashboardButton()}
  `;

  return sendEmail({
    to,
    subject: `Payment reminder: ${money(totalDue)} due`,
    html: emailLayout({
      title: "Payment reminder",
      preheader: `${money(totalDue)} outstanding · please pay by the end of ${monthEnd}`,
      bodyContent,
    }),
    idempotencyKey,
  });
};

export const sendContactMessageEmail = async ({ name, email, subject, message }) => {
  const recipient = process.env.CONTACT_RECIPIENT_EMAIL;
  if (!recipient) {
    throw new Error("CONTACT_RECIPIENT_EMAIL is not configured");
  }

  const bodyContent = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
           style="border-collapse:collapse;">
      <tr>
        <td style="padding:4px 0;width:70px;font-size:13px;color:#6b7280;">From</td>
        <td style="padding:4px 0;font-size:14px;color:#111827;">${esc(name)}</td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:13px;color:#6b7280;">Email</td>
        <td style="padding:4px 0;font-size:14px;color:#111827;">${esc(email)}</td>
      </tr>
    </table>
    <div style="margin-top:16px;padding-top:16px;border-top:1px solid #e5e7eb;
                font-size:15px;line-height:1.7;color:#374151;">
      ${esc(message).replace(/\r?\n/g, "<br/>")}
    </div>
    ${noteParagraph("Reply to this email to respond directly to the sender.")}
  `;

  return sendEmail({
    to: recipient,
    replyTo: email,
    subject: `Website contact: ${subject}`,
    html: emailLayout({
      title: subject,
      preheader: message.slice(0, 100),
      bodyContent,
    }),
  });
};