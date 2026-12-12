// server/utils/paymentChannel.js
// How a payment was made, in words — shared by receipts, reports, CSV and
// PDF so every document names a channel the same way.
//   channelLabel("manual", "mobile_banking", "bkash") → "Offline · Mobile banking · bKash"
const PROVIDER_LABELS = {
  bkash: "bKash", nagad: "Nagad", rocket: "Rocket", upay: "Upay",
  visa: "Visa", mastercard: "Mastercard", amex: "Amex", cash: "Cash",
};
const METHOD_LABELS = {
  mobile_banking: "Mobile banking", card: "Card", internet_banking: "Internet banking",
  bank_transfer: "Bank deposit", cash: "Cash", unknown: "Not recorded",
};

// "sonali bank plc" → "Sonali Bank PLC" (company suffixes stay as written).
const titleCase = (text) =>
  String(text)
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bPlc\b/g, "PLC");

// "bkash" → "bKash", "sonali bank" → "Sonali Bank" (bank names are stored lower-case).
export const providerLabel = (provider) =>
  provider ? PROVIDER_LABELS[provider] ?? titleCase(provider) : "";

export const methodLabel = (method) => METHOD_LABELS[method] ?? (method ? titleCase(method) : "");

// Full label for reconciliation tables (admin): source · method · provider.
export const channelLabel = (source, method, provider) => {
  if (method === "cash") return "Cash (office)";
  const who = providerLabel(provider);
  const how = METHOD_LABELS[method] ?? method;
  const where = source === "online" ? "Online (SSLCommerz)" : "Offline";
  return who ? `${where} · ${how} · ${who}` : `${where} · ${how}`;
};

// From a Payment document.
export const paymentChannelLabel = (payment = {}) =>
  channelLabel(
    payment.gateway === "manual" ? "manual" : "online",
    payment.method ?? "unknown",
    payment.provider ?? "",
  );

// Member-facing wording, as in the payment history screen and the receipt:
// "bKash (mobile banking)", "Bank deposit - Sonali Bank", "Cash (office)".
export const paymentMethodText = (payment = {}) => {
  if (payment.gateway !== "manual") {
    return payment.provider ? `Online (SSLCommerz) - ${providerLabel(payment.provider)}` : "Online (SSLCommerz)";
  }
  if (payment.method === "cash") return "Cash (office)";
  if (payment.method === "bank_transfer") {
    return payment.provider ? `Bank deposit - ${providerLabel(payment.provider)}` : "Bank deposit";
  }
  if (payment.method === "mobile_banking") {
    return payment.provider ? `${providerLabel(payment.provider)} (mobile banking)` : "Mobile banking";
  }
  return "Offline";
};

// The reference the MEMBER can recognise: the TrxID from their bKash SMS,
// the bank slip number, the office receipt-book number, or our gateway
// transaction ID. The internal "MAN-…" id of an offline payment means
// nothing outside the system, so it is never returned here.
export const paymentReference = (payment = {}) => {
  if (payment.gateway !== "manual") {
    return payment.transactionId ? { label: "Transaction ID", value: payment.transactionId } : null;
  }
  if (payment.method === "cash") {
    return payment.receiptBookNo ? { label: "Receipt Book No", value: payment.receiptBookNo } : null;
  }
  if (!payment.externalRef) return null;
  if (payment.method === "mobile_banking") return { label: "TrxID", value: payment.externalRef };
  if (payment.method === "bank_transfer") return { label: "Deposit Ref", value: payment.externalRef };
  return { label: "Reference", value: payment.externalRef };
};

// One word for tight spaces (statement lines), as in the member's payment
// history: "Online", "bKash", "Bank deposit", "Cash".
export const paymentChannelShort = (payment = {}) => {
  if (payment.gateway !== "manual") return "Online";
  if (payment.method === "cash") return "Cash";
  if (payment.method === "bank_transfer") return "Bank deposit";
  return providerLabel(payment.provider) || "Mobile banking";
};
