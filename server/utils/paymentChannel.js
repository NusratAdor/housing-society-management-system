// server/utils/paymentChannel.js
// Human label for a payment channel, shared by reports, CSV and PDF.
//   channelLabel("manual", "mobile_banking", "bkash") → "Manual · Mobile banking · bKash"
const PROVIDER_LABELS = {
  bkash: "bKash", nagad: "Nagad", rocket: "Rocket", upay: "Upay",
  visa: "Visa", mastercard: "Mastercard", amex: "Amex", cash: "Cash",
};
const METHOD_LABELS = {
  mobile_banking: "Mobile banking", card: "Card", internet_banking: "Internet banking",
  bank_transfer: "Bank deposit", cash: "Cash", unknown: "Not recorded",
};
export const channelLabel = (source, method, provider) => {
  if (method === "cash") return "Cash (office)";
  const who = PROVIDER_LABELS[provider] ?? (provider ? provider.replace(/\b\w/g, (c) => c.toUpperCase()) : "");
  const how = METHOD_LABELS[method] ?? method;
  const where = source === "online" ? "Online (SSLCommerz)" : "Manual";
  return who ? `${where} · ${how} · ${who}` : `${where} · ${how}`;
};


// From a Payment document.
export const paymentChannelLabel = (payment = {}) =>
  channelLabel(
    payment.gateway === "manual" ? "manual" : "online",
    payment.method ?? "unknown",
    payment.provider ?? "",
  );
