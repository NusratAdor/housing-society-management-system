// server/utils/paymentFilters.js
//
// Shared Payment query filters, so two places never drift apart.

// Money actually received through this system: every cash total, collection
// report and "last payment" uses this. Opening credit (office records carried
// over at registration) is credit, not cash received, so it is left out.
export const CASH_PAYMENT = {
  status: "completed",
  isOpeningCredit: { $ne: true },
};

// Late online payment: the gateway took the money after we closed the
// session ("failed" WITH a gateway validation id) — money received, not in
// the ledger yet. Used by the admin reconcile list and the "Needs your
// attention" count.
export const NEEDS_RECONCILE = {
  status: "failed",
  gateway: { $ne: "manual" },
  gatewayValidationId: { $exists: true },
};
