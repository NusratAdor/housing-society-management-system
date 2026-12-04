// client/src/utils/formatMoney.js
//
// One money format for the whole UI, the same as the backend PDFs
// (pdfService: toLocaleString("en-US") → "4,500"). The locale is fixed on
// purpose: without it a phone set to Bangla prints "৳১২,৫০০" inside
// English text (FE-BUG-010). Display only — never use for calculations.

export const formatAmount = (n) => Number(n || 0).toLocaleString("en-US");

export const formatTaka = (n) => `৳${formatAmount(n)}`;
