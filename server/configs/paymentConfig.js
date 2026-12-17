import { normalizeBdMobile } from "../utils/phoneUtils.js";

// Advance limit: credit may cover months up to this many months after the
// current Dhaka month (5 years, rolling: each new month opens one more).
// Example (now = Dec 2026): advance can cover up to Dec 2031.
export const MAX_PREPAY_MONTHS = 60;

// Highest monthly fee accepted anywhere (typo guard, not a business rule).
export const MAX_MONTHLY_FEE = 10_000;

// How far ahead a fee change can be scheduled (5 years, rolling from the
// current Dhaka month).
export const MAX_FEE_SCHEDULE_MONTHS = 60;
// ─── Payment channels ───────────────────────────────────────────────────────
// PAYMENTS_ONLINE_ENABLED: "true" only once the SSLCommerz merchant account is
// live (or on the trial server for sandbox tests). Anything else = off, and
// the backend refuses to start a gateway session (the UI button is only UX).
export const isOnlinePaymentEnabled = () =>
  String(process.env.PAYMENTS_ONLINE_ENABLED ?? "").trim().toLowerCase() === "true";

// Instruments (Payment.method) and MFS providers members can report.
export const PAYMENT_METHODS = [
  "mobile_banking",
  "card",
  "internet_banking",
  "bank_transfer",
  "cash",
];
export const MFS_PROVIDERS = ["bkash", "nagad", "rocket", "upay"];

// The society's OWN receiving accounts, from env (never from the client).
// A provider without a VALID account configured is not offered to members,
// so a typo in the env can never show members a wrong number.
//   PAYMENT_ACCOUNT_BKASH=01XXXXXXXXX  (also _NAGAD, _ROCKET, _UPAY)
//   PAYMENT_BANK_NAME, PAYMENT_BANK_ACCOUNT_NAME, PAYMENT_BANK_ACCOUNT_NO,
//   PAYMENT_BANK_BRANCH
const BANK_ACCOUNT_NO = /^[0-9][0-9 -]{5,28}[0-9]$/;
const warned = new Set();
const warnOnce = (key, message) => {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(`[PaymentConfig] ${message}`);
};

export const getManualPaymentAccounts = () => {
  const env = (key) => String(process.env[key] ?? "").trim();

  const mfs = [];
  for (const provider of MFS_PROVIDERS) {
    const key = `PAYMENT_ACCOUNT_${provider.toUpperCase()}`;
    if (!env(key)) continue;
    const e164 = normalizeBdMobile(env(key));
    if (!e164) {
      warnOnce(key, `${key} is not a valid Bangladeshi mobile number — ${provider} is hidden`);
      continue;
    }
    mfs.push({ provider, number: `0${e164.slice(4)}` }); // "+8801711…" → "01711…"
  }

  let bank = null;
  if (env("PAYMENT_BANK_ACCOUNT_NO")) {
    const accountNo = env("PAYMENT_BANK_ACCOUNT_NO");
    const bankName = env("PAYMENT_BANK_NAME");
    if (!BANK_ACCOUNT_NO.test(accountNo) || bankName.length < 2) {
      warnOnce("bank", "PAYMENT_BANK_NAME / PAYMENT_BANK_ACCOUNT_NO invalid — bank deposit is hidden");
    } else {
      bank = {
        bankName: bankName.slice(0, 60),
        accountName: env("PAYMENT_BANK_ACCOUNT_NAME").slice(0, 80),
        accountNo,
        branch: env("PAYMENT_BANK_BRANCH").slice(0, 80),
      };
    }
  }

  return { mfs, bank };
};

// Bank names are stored lower-case with single spaces, so "Sonali  Bank"
// and "sonali bank" are one provider for the duplicate-reference index.
export const normalizeBankName = (value) =>
  String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
