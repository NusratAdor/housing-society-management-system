// server/services/sslCommerzService.js
//
// SSLCommerz integration — validation API call.
//
// Why a dedicated service file:
//   The validation API call is used by paymentCallback.
//   Keeping it isolated makes it easy to mock in tests
//   and easy to swap if the payment gateway changes.
//
// CRITICAL SECURITY NOTE:
//   Without calling the validation API, ANY attacker who discovers
//   your /api/payments/callback URL can POST fake payment data and
//   mark payments as completed without paying a single taka.
//   The validation API call is non-negotiable for production.
//
// CHANGE (this pass): verifySSLCommerzPayment now also requires
// expectedAmount, and cross-checks it against the amount SSLCommerz's
// Validation API actually confirms was paid. Without this check, the
// function only verified WHO paid and THAT a payment happened — never
// HOW MUCH. SSLCommerz's own integration guidance calls this out
// specifically: the validation response's amount/currency must be
// checked against your expected order amount, since this is the step
// that would catch tampering during the checkout redirect (the amount
// sent to the gateway at session-creation could, in principle, differ
// from what the gateway ultimately reports as paid). A small floating-
// point tolerance is used since gateway amounts are returned as
// strings and can carry minor formatting differences.

import axiosLib from "axios";
import Payment from "../models/Payment.js";
import Notification from "../models/Notification.js";
import Member from "../models/Member.js";

const AMOUNT_TOLERANCE = 0.01; // BDT — accounts for string/float formatting only

// ─── verifySSLCommerzPayment ──────────────────────────────────────────────────
// Calls the SSLCommerz validation API to confirm a payment is genuine.
//
// Parameters:
//   valId          — the val_id from the IPN callback body
//   tranId         — the tran_id (our transaction ID) for cross-referencing
//   expectedAmount — the amount (BDT) our system expects this payment to
//                    have been for, from our own Payment record — REQUIRED.
//
// Returns: { isValid, validationData, reason? }
// Throws on network error — let the caller decide how to handle.

export const verifySSLCommerzPayment = async ({ valId, tranId, expectedAmount }) => {


// valId: "241128abc999"
// tranId: "TX-1732512345678-12m901"
// expectedAmount: 1400 (payment.amount (DB value) )


  if (expectedAmount === undefined || expectedAmount === null) {
    // Fail closed — a missing expected amount must never be treated as
    // "skip the check". This should only ever happen from a programming
    // error at the call site, never in normal operation.
    throw new Error("verifySSLCommerzPayment requires expectedAmount");
  }

  const storeId   = process.env.SSLCOMMERZ_STORE_ID?.trim();
  const storePass = process.env.SSLCOMMERZ_STORE_PASS?.trim();

  const isLive = process.env.SSLCOMMERZ_IS_LIVE === "true";

  const validationUrl = isLive
    ? "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php"
    : "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php";


    // GET request is sent to SSLCommerz's validation API to confirm a payment is genuine.
    // axiosLib is used to make the request.

  const response = await axiosLib.get(validationUrl, {
    params: {
      val_id:      valId,
      store_id:    storeId,
      store_passwd: storePass,
      format:      "json",
    },
    timeout: 10000, // 10 second timeout for the validation call
    // after 10 seconds, timeout error is thrown which is caught in paymentCallback and VALIDATION_API_ERROR is returned so that gateway can retry the payment.
  });


  const data          = response.data;

  // data: { status: "VALID", tran_id: "TX-1732512345678-12m901", amount: "1400.00", currency_type: "BDT" }

  const validStatuses = ["VALID", "VALIDATED"];
  const statusIsValid = validStatuses.includes(data?.status);

  if (!statusIsValid) {
    return { isValid: false, validationData: data };
  }

  // Cross-reference the transaction ID to prevent replay attacks
  // (using a valid val_id from payment A to confirm payment B)
  if (data.tran_id !== tranId) {
    return {
      isValid:        false,
      validationData: data,
      reason:         "Transaction ID mismatch — possible replay attack",
    };
  }

  // Cross-reference the confirmed amount against what we expect this
  // payment to be for. "amount" in SSLCommerz's response is the
  // customer-paid transaction amount (not store_amount, which is net
  // of gateway fees — the wrong field to compare against our order total).
  const confirmedAmount = Number(data.amount);
  // confirmedAmount = 1400

  if (!Number.isFinite(confirmedAmount)) {
    return {
      isValid:        false,
      validationData: data,
      reason:         "Validation response did not include a valid amount",
    };
  }

  // expectedAmount = 1400
  // amountDiff = 0 <= 0.01 
  const amountDiff = Math.abs(confirmedAmount - Number(expectedAmount));
  if (amountDiff > AMOUNT_TOLERANCE) {
    return {
      isValid:        false,
      validationData: data,
      reason:         `Amount mismatch — expected ৳${expectedAmount}, gateway confirmed ৳${confirmedAmount}`,
    };
  }

  // edge case: expectedAmount = 1400
  // gateway confirms data.amount = "400.00" -> amountDiff = 1000 > 0.01 -> isValid:false, reason: "Amount mismatch — expected ৳1400, gateway confirmed ৳500"
 

  // Currency check — this system only ever deals in BDT.
  if (data.currency_type && data.currency_type !== "BDT") {
    return {
      isValid:        false,
      validationData: data,
      reason:         `Unexpected currency: ${data.currency_type}`,
    };
  }

  return { isValid: true, validationData: data };
};
// ─── recordGatewayConfirmation ───────────────────────────────────────────────
// The ONE place a gateway confirmation is recorded. Called from:
//   - the IPN callback      (POST /api/payments/callback)  source "IPN"
//   - the success redirect  (POST /payment/success)        source "REDIRECT"
// Two independent channels: if the IPN is lost (server asleep, network
// error), the member's own redirect still records the payment, and the
// reverse. Nothing in the request body is trusted — the gateway's
// validation API decides. Safe to call any number of times: the only state
// change is a conditional pending/failed -> verified update.
//
// Returns { result, httpStatus }. Throws only on unexpected DB errors.

// Channel details for the ledger, taken ONLY from the validation API response
// (never from the browser or the IPN body). SSLCommerz card_brand is one of
// VISA, MASTER, AMEX, IB or MOBILE BANKING; card_type is "<CODE>-<name>",
// e.g. "BKASH-BKash", "VISA-Brac bank". Unknown values stay null.
const MFS_CODES = { bkash: "bkash", nagad: "nagad", upay: "upay", rocket: "rocket" };
const CARD_BRANDS = { VISA: "visa", MASTER: "mastercard", MASTERCARD: "mastercard", AMEX: "amex" };

export const mapGatewayDetails = (data = {}) => {
  const brand = String(data.card_brand ?? "").trim().toUpperCase().replace(/\s+/g, "");
  const cardType = String(data.card_type ?? "").trim().slice(0, 80);
  const code = cardType.split("-")[0].trim().toLowerCase();

  let method = null;
  let provider = null;
  if (brand === "MOBILEBANKING") {
    method = "mobile_banking";
    provider = MFS_CODES[code] ?? (code.startsWith("dbbl") ? "rocket" : code || null);
  } else if (brand === "IB") {
    method = "internet_banking";
    provider = code || null;
  } else if (CARD_BRANDS[brand]) {
    method = "card";
    provider = CARD_BRANDS[brand];
  }

  // tran_date is Dhaka local time "YYYY-MM-DD HH:mm:ss".
  const tranDate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(data.tran_date ?? ""))
    ? new Date(`${data.tran_date.replace(" ", "T")}+06:00`)
    : null;

  const risk = Number.parseInt(data.risk_level, 10);
  const bankTranId = typeof data.bank_tran_id === "string" ? data.bank_tran_id.trim().slice(0, 80) : "";

  return {
    method,
    provider,
    externalRef: bankTranId || null,
    gatewayCardType: cardType || null,
    riskLevel: Number.isInteger(risk) ? risk : null,
    receivedAt: tranDate && !Number.isNaN(tranDate.getTime()) ? tranDate : null,
  };
};

// ─── Ask SSLCommerz: was this tran_id paid? ──────────────────────────────────
// Transaction Query API (by tran_id). Used BEFORE we give up on an open
// online session (member cancels it, or it is 60 min old), so a session
// that was really paid is never closed as "failed".
// Returns { state: "PAID", status, valId } | { state: "WAITING" } | { state: "NOT_PAID" }.
// Throws when SSLCommerz can't be reached or the store is not accepted —
// the caller must then leave the session open ("can't check now").
export const queryGatewayTransaction = async (tranId) => {
  const storeId = process.env.SSLCOMMERZ_STORE_ID?.trim();
  const storePass = process.env.SSLCOMMERZ_STORE_PASS?.trim();
  if (!storeId || !storePass) throw new Error("SSLCommerz credentials are not configured");

  const url =
    process.env.SSLCOMMERZ_IS_LIVE === "true"
      ? "https://securepay.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php"
      : "https://sandbox.sslcommerz.com/validator/api/merchantTransIDvalidationAPI.php";

  const { data } = await axiosLib.get(url, {
    params: { tran_id: tranId, store_id: storeId, store_passwd: storePass, format: "json" },
    timeout: 10000,
  });

  // APIConnect: DONE = answered. INVALID_REQUEST / FAILED / INACTIVE = we
  // got no real answer, so we must not conclude "not paid".
  if (data?.APIConnect !== "DONE") {
    throw new Error(`SSLCommerz query not answered (APIConnect: ${data?.APIConnect ?? "none"})`);
  }

  const attempts = Array.isArray(data.element) ? data.element : [];
  const paid = attempts.find(
    (a) => ["VALID", "VALIDATED"].includes(a?.status) && typeof a?.val_id === "string" && a.val_id,
  );
  if (paid) return { state: "PAID", status: paid.status, valId: paid.val_id };
  if (attempts.some((a) => a?.status === "PENDING")) return { state: "WAITING" };
  return { state: "NOT_PAID" }; // none found, or only FAILED / CANCELLED attempts
};

// ─── Close an open online session safely ─────────────────────────────────────
// Asks the gateway first, then:
//   PAID     → recorded exactly like an IPN (validated, amount-checked) → "verified"
//   NOT_PAID → pending → failed (the lock is released)
//   anything else (waiting, gateway down, validation error) → left as it is
// Returns "PAID" | "CANCELLED" | "UNKNOWN".
export const settleOpenSession = async (payment, { source }) => {
  let answer;
  try {
    answer = await queryGatewayTransaction(payment.transactionId);
  } catch (error) {
    console.warn(`[${source}] Gateway check failed for ${payment.transactionId}: ${error.message}`);
    return "UNKNOWN";
  }

  if (answer.state === "PAID") {
    const out = await recordGatewayConfirmation({
      tranId: payment.transactionId,
      status: answer.status,
      valId: answer.valId,
      source,
    });
    return ["OK", "MANUAL_RECONCILIATION_REQUIRED"].includes(out.result) ? "PAID" : "UNKNOWN";
  }
  if (answer.state === "WAITING") return "UNKNOWN";

  const closed = await Payment.updateOne(
    { _id: payment._id, status: "pending" },
    { $set: { status: "failed" } },
  );
  if (closed.modifiedCount === 1) return "CANCELLED";

  // Something moved it meanwhile (e.g. the IPN arrived a moment ago).
  const now = await Payment.findById(payment._id).select("status").lean();
  if (["verified", "processing", "completed"].includes(now?.status)) return "PAID";
  return now?.status === "failed" ? "CANCELLED" : "UNKNOWN";
};

export const recordGatewayConfirmation = async ({
  tranId,
  status,
  valId,
  source = "IPN",
}) => {
  const tag = `[${source}]`;

  if (typeof tranId !== "string" || !tranId.trim()) {
    console.error(`${tag} Missing or invalid tran_id`);
    return { result: "MISSING_TRAN_ID", httpStatus: 400 };
  }

  // Manual payments are never touched by the gateway path, even if someone
  // posts their transactionId to the IPN endpoint.
  const payment = await Payment.findOne({ transactionId: tranId, gateway: { $ne: "manual" } });

  if (!payment) {
    console.error(`${tag} No payment found for tran_id: ${tranId}`);
    return { result: "PAYMENT_NOT_FOUND", httpStatus: 200 };
  }

  // "failed" is allowed on purpose: the expiry job marks abandoned sessions
  // failed. If the gateway later confirms real money for one, it must still
  // be recorded. "rejected" (an admin decision) is never revived.
  if (!["pending", "failed"].includes(payment.status)) {
    console.info(`${tag} Payment ${tranId} is "${payment.status}" — ignoring`);
    return { result: "OK", httpStatus: 200 };
  }

  const successStatuses = ["VALID", "VALIDATED"];
  if (!successStatuses.includes(status) || typeof valId !== "string" || !valId) {
    console.info(
      `${tag} Payment ${tranId}: non-success (status: ${status}) — no state change`,
    );
    return { result: "IGNORED", httpStatus: 200 };
  }

  let verificationResult;
  try {
    verificationResult = await verifySSLCommerzPayment({
      valId,
      tranId,
      expectedAmount: payment.amount,
    });
  } catch (verifyError) {
    console.error(`${tag} Validation API error for ${tranId}:`, verifyError.message);
    // 500 so the gateway retries the IPN later.
    return { result: "VALIDATION_API_ERROR", httpStatus: 500 };
  }

  if (!verificationResult.isValid) {
    console.warn(
      `${tag} Payment ${tranId} failed gateway validation — no state change:`,
      verificationResult.reason || verificationResult.validationData?.status,
    );
    return { result: "VALIDATION_FAILED", httpStatus: 200 };
  }

  // Null fields are left out so nothing is overwritten with "unknown".
  const gatewayDetails = Object.fromEntries(
    Object.entries(mapGatewayDetails(verificationResult.validationData)).filter(
      ([, value]) => value !== null,
    ),
  );
  if (gatewayDetails.riskLevel === 1) {
    console.warn(`${tag} Payment ${tranId} flagged RISKY by SSLCommerz — admin must check before confirming`);
  }

  let verified;
  try {
    verified = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ["pending", "failed"] } },
      {
        $set: {
          gatewayValidationId: valId,
          status: "verified",
          verifiedAt: new Date(),
          ...gatewayDetails,
        },
      },
      { new: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;

    // The member already started another payment, so reviving this one would
    // break the one-active-payment index. Money WAS received: keep the proof
    // ON the record (status stays "failed") so the office can find it with
    //   db.payments.find({ status: "failed", gatewayValidationId: { $exists: true } })
    // instead of it living only in a server log.
    await Payment.updateOne(
      { _id: payment._id, status: "failed" },
      { $set: { gatewayValidationId: valId, verifiedAt: new Date(), ...gatewayDetails } },
    );
    console.error(
      `${tag} MANUAL RECONCILIATION NEEDED: gateway confirmed ${tranId} ` +
        `(val_id ${valId}) but the member has another active payment.`,
    );
    // FIX F39: a server log is lost on restart and nobody reads it. Money
    // was received, so tell the admins in the app (once per payment).
    try {
      const member = await Member.findById(payment.member).select("name membershipNo").lean();
      const who = member ? `${member.name} (#${member.membershipNo})` : "a member";
      await Notification.create({
        type: "Payment",
        adminOnly: true,
        clerkUserId: null,
        eventKey: `GATEWAY_RECONCILE:${payment._id}`,
        content:
          `Late online payment of ৳${payment.amount} from ${who}. ` +
          "Review it in Manage Payments → Verified Payments.",
      });
    } catch (notifyError) {
      if (notifyError?.code !== 11000) {
        console.error(`${tag} Reconciliation alert not saved:`, notifyError.message);
      }
    }
    return { result: "MANUAL_RECONCILIATION_REQUIRED", httpStatus: 200 };
  }

  if (verified) {
    console.info(`${tag} Payment ${tranId} verified — awaiting admin confirmation`);
  } else {
    console.info(`${tag} Payment ${tranId} already moved on — skipped`);
  }

  return { result: "OK", httpStatus: 200 };
};
