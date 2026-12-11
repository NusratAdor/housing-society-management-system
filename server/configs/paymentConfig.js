// Max months of fees a member may hold as prepaid credit at once.
export const MAX_PREPAY_MONTHS = 12;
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
// A provider without an account configured is not offered to members.
//   PAYMENT_ACCOUNT_BKASH=01XXXXXXXXX  (also _NAGAD, _ROCKET, _UPAY)
//   PAYMENT_BANK_NAME, PAYMENT_BANK_ACCOUNT_NAME, PAYMENT_BANK_ACCOUNT_NO,
//   PAYMENT_BANK_BRANCH
export const getManualPaymentAccounts = () => {
  const env = (key) => String(process.env[key] ?? "").trim();
  const mfs = MFS_PROVIDERS.map((provider) => ({
    provider,
    number: env(`PAYMENT_ACCOUNT_${provider.toUpperCase()}`),
  })).filter((account) => account.number);

  const bank = env("PAYMENT_BANK_ACCOUNT_NO")
    ? {
        bankName: env("PAYMENT_BANK_NAME"),
        accountName: env("PAYMENT_BANK_ACCOUNT_NAME"),
        accountNo: env("PAYMENT_BANK_ACCOUNT_NO"),
        branch: env("PAYMENT_BANK_BRANCH"),
      }
    : null;

  return { mfs, bank };
};
