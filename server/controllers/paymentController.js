// server/controllers/paymentController.js
//
// Member-facing payment endpoints.
//
// CHANGE (this pass):
//   createPaymentSession
//     - Uses req.member (already loaded by protect) and requires
//       status === "active" — no extra query, and a removed member can
//       never start a payment even if a route forgets requireActiveMember.
//     - If the gateway call throws (timeout/network) the pending Payment is
//       marked failed, so the member is not locked out by the
//       one-active-payment guard.
//     - No longer logs the raw gateway response or response headers.
//     - Sends presentAddress (Member has no "address" field).
//   paymentCallback (public IPN — NOT authenticated)
//     - tran_id must be a string (blocks NoSQL operator injection).
//     - It no longer moves a payment to "failed" based on unauthenticated
//       body fields (status / val_id). Anyone who guessed a tran_id could
//       kill a real payment. The ONLY transition it makes is
//       pending -> verified, and only after the gateway's own validation
//       API confirms transaction ID, amount and currency.
//   getMemberHistory: ?limit is now safely parsed.

import mongoose from "mongoose";
import Member from "../models/Member.js";
import Payment from "../models/Payment.js";
import {
  getMemberPaymentHistory,
  getPaymentAllocationDetails,
} from "../services/paymentService.js";
import axiosLib from "axios";
import { validatePaymentSelection } from "../services/paymentValidationService.js";
import { recordGatewayConfirmation, settleOpenSession } from "../services/sslCommerzService.js";

import {
  getMemberFullDashboardData,
  getMemberTransactionHistory,
} from "../services/dashboardService.js";
import { isOnlinePaymentEnabled } from "../configs/paymentConfig.js";
import { writeAuditLog } from "../services/auditService.js";

// ─── GET /api/payments/me/breakdown ───────────────────────────────────────────

export const getDueBreakdown = async (req, res) => {
  try {
    const member = await Member.findOne({
      clerkUserId: req.clerkUserId,
    }).lean();

    if (!member) {
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });
    }

    const data = await getMemberFullDashboardData(member._id);

//     {
//   "success": true,
//   "monthlyDues": [...],
//   "extraCharges": [...],
//   "totalDue": 3500,
//   "advanceBalance": 200
// }

    return res.status(200).json({ success: true, ...data });
  } catch (error) {
    console.error("getDueBreakdown error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── GET /api/payments/me ─────────────────────────────────────────────────────

export const getMemberPayments = async (req, res) => {
  try {
    const member = await Member.findOne({
      clerkUserId: req.clerkUserId,
    }).lean();

    if (!member) {
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });
    }

    const payments = await getMemberPaymentHistory(member._id);

    return res.status(200).json({ success: true, payments });
  } catch (error) {
    console.error("getMemberPayments error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "payments": [
//     {
//       "_id": "...",
//       "amount": 2500,
//       "status": "confirmed",
//       "transactionId": "TX-...",
//       "createdAt": "..."
//     }
//   ]
// }



// ─── GET /api/payments/me/history ─────────────────────────────────────────────

export const getMemberHistory = async (req, res) => {
  try {
    const member = await Member.findOne({
      clerkUserId: req.clerkUserId,
    }).lean();

    if (!member) {
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });
    }

    // ?limit=abc used to become NaN. Default 24, allowed range 1-100.
    const requestedLimit = Number.parseInt(req.query.limit, 10);
    const limit = Math.min(
      Math.max(Number.isNaN(requestedLimit) ? 24 : requestedLimit, 1),
      100,
    );

    const history = await getMemberTransactionHistory(member._id, limit);

    return res.status(200).json({ success: true, history });
  } catch (error) {
    console.error("getMemberHistory error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "history": [ ... ]
// }

// ─── POST /api/payments/me/sessions/:id/cancel ───────────────────────────────
// The member closes their OWN unfinished online session (left the payment
// page, wants to pay another way). We never just believe "I didn't pay":
// SSLCommerz is asked first (settleOpenSession).
//   PAID      → not cancelled; recorded as received (verified), lock stays
//   CANCELLED → failed; the member can pay again (online or offline)
//   UNKNOWN   → nothing changes; try again later (503)
// Offline reports can never be cancelled here.
export const cancelOwnPendingSession = async (req, res, next) => {
  try {
    const payment = await Payment.findOne({
      _id: req.params.id,
      member: req.member._id,
      status: "pending",
      gateway: { $ne: "manual" },
    })
      .select("_id amount transactionId")
      .lean();

    if (!payment) {
      return res.status(404).json({ success: false, message: "No unfinished online payment to cancel" });
    }

    const outcome = await settleOpenSession(payment, { source: "CANCEL" });

    if (outcome === "PAID") {
      return res.status(200).json({
        success: true,
        result: "PAID",
        message: "Your payment was received. It is waiting for office approval.",
      });
    }

    if (outcome === "UNKNOWN") {
      return res.status(503).json({
        success: false,
        code: "GATEWAY_CHECK_UNAVAILABLE",
        message: "We couldn't confirm this payment with the gateway right now. Please try again in a few minutes.",
      });
    }

    // Not money: the session never reached the ledger. Best-effort audit.
    await writeAuditLog({
      action: "PAYMENT_SESSION_CANCELLED",
      performedBy: req.clerkUserId,
      targetId: payment._id,
      description: `Member cancelled an unpaid online payment of ৳${payment.amount} (${payment.transactionId}); gateway confirmed it was not paid`,
      before: { status: "pending" },
      after: { status: "failed" },
      metadata: { memberId: String(req.member._id), transactionId: payment.transactionId },
    });

    return res.status(200).json({
      success: true,
      result: "CANCELLED",
      message: "Online payment cancelled. You can pay again.",
    });
  } catch (error) {
    return next(error);
  }
};

// ─── GET /api/payments/:id/allocations ───────────────────────────────────────

export const getPaymentAllocations = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid payment ID" });
    }

    const member = await Member.findOne({
      clerkUserId: req.clerkUserId,
    }).lean();

    if (!member) {
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });
    }

    const payment = await Payment.findOne({
      _id: id,
      member: member._id,
    }).lean();

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found or does not belong to you",
      });
    }

    const details = await getPaymentAllocationDetails(id);

    return res.status(200).json({
      success: true,
      payment,
      ...details,
    });
  } catch (error) {
    console.error("getPaymentAllocations error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};


// {
//   "success": true,
//   "payment": { ... },
//   "monthlyAllocations": [...],
//   "extraAllocations": [...],
//   "advanceUsed": 0
// }


// ─── POST /api/payments/create ────────────────────────────────────────────────
// Creates an SSLCommerz payment session.
//
// Request body:
//   selectedMonthlyIds  (Array<string>) — MonthlyCharge _ids to pay
//   selectedExtraIds    (Array<string>) — ExtraCharge _ids to pay
//   advanceAmount       (Number)        — optional extra to bank as credit

export const createPaymentSession = async (req, res) => {
  let payment = null; // payment document not created in db
  let gatewayUrl = null; // haven't received payment pages link yet

  try {
    // Online payment is OFF until the SSLCommerz merchant account is live.
    // Enforced here, not only by hiding the button.
    if (!isOnlinePaymentEnabled()) {
      return res.status(503).json({
        success: false,
        code: "ONLINE_PAYMENT_DISABLED",
        message:
          "Online payment is not available yet. Please pay by bKash, Nagad, Rocket, Upay, " +
          "bank deposit or cash at the office, then report the payment here.",
      });
    }

    const {
      selectedMonthlyIds = [],
      selectedExtraIds = [],
      advanceAmount = 0,
    } = req.body;

//  { 
// selectedMonthlyIds: ["m_aug", "m_sep"], 
// selectedExtraIds: ["e_gate"], advanceAmount: 200 }

    if (
      !Array.isArray(selectedMonthlyIds) ||
      !Array.isArray(selectedExtraIds)
    ) {
      return res.status(400).json({
        success: false,
        message: "selectedMonthlyIds and selectedExtraIds must be arrays",
      });
    }

    // protect already loaded req.member; fall back to a query only if absent.
    const member =
      req.member ?? (await Member.findOne({ clerkUserId: req.clerkUserId }));

    if (!member) {
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });
    }

    if (member.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "This account is not active and cannot make payments.",
      });
    }

    // ── One-active-payment guard ────────────────────────────────────────
    // A member may only have ONE payment in flight at any time.
    // (The database-level partial unique index is the real guarantee —
    // see the 11000 handling in the catch block.)
    const existingActive = await Payment.findOne({
      member: member._id,
      status: { $in: ["pending", "verified", "processing"] },
    })
      .select("_id status gateway")
      .lean();

    if (existingActive) {
      let message =
        "You already have a payment awaiting admin confirmation. Please wait for it to be confirmed before starting a new one.";
      if (existingActive.gateway === "manual") {
        message =
          "You reported an offline payment that the office has not checked yet. Please wait until it is approved or rejected.";
      } else if (existingActive.status === "pending") {
        message =
          "You already have an online payment in progress. Complete it, or cancel it on the payment page, before starting a new one.";
      }
      return res.status(409).json({ success: false, message });
    }

//     if there is a already a pending payment then --
//     {
//   "success": false,
//   "message": "You already have a payment in progress..."
// }

    let validationResult;
    try {
      validationResult = await validatePaymentSelection({
        memberId: member._id,
        selectedMonthlyIds,
        selectedExtraIds,
        advanceAmount,
      });


// validationResult = {
//   totalAmount: 1400,
//   selectedMonthly: [
//     { _id: "m_aug", month: 8, year: 2026, amount: 500, status: "Unpaid" },
//     { _id: "m_sep", month: 9, year: 2026, amount: 500, status: "Unpaid" }
//   ],
//   selectedExtra: [
//     { _id: "e_gate", amount: 200, status: "Unpaid" }
//   ],
//   extraChargeAmounts: { "e_gate": 200 },
//   advanceAmount: 200
// }


    } catch (validationError) {
      return res.status(400).json({
        success: false,
        message: validationError.message,
      });
    }


    const {
      totalAmount,
      selectedMonthly,
      selectedExtra,
      extraChargeAmounts,
      advanceAmount: verifiedAdvanceAmount,
    } = validationResult;



    const storeId = process.env.SSLCOMMERZ_STORE_ID?.trim();
    const storePass = process.env.SSLCOMMERZ_STORE_PASS?.trim();
    const BACKEND = process.env.BACKEND_URL?.trim();

    if (!storeId || !storePass || !BACKEND) {
      return res.status(500).json({
        success: false,
        message: "Payment service is not configured. Contact administrator.",
      });
    }

    const tranId = `TX-${Date.now()}-${String(member._id).slice(-6)}`;

    // tranId: "TX-1732512345678-2345ab" (timestamp + member._id's last 6 digits)

  
    payment = await Payment.create({
      member: member._id,
      amount: totalAmount,
      advanceAmount: verifiedAdvanceAmount,
      transactionId: tranId,
      status: "pending",
      gateway: "sslcommerz",

      pendingMonthlyIds: selectedMonthly.map((c) => c._id),
      pendingExtraIds: selectedExtra.map((c) => c._id),
      pendingExtraAmounts: extraChargeAmounts,
    });


//  { 
// _id: "65f300000000000000001111", 
// amount: 1400, 
// advanceAmount: 200, 
// transactionId: "TX-1732512345678-2345ab", 
// status: "pending", 
// pendingMonthlyIds: ["m_aug", "m_sep"],
// pendingExtraIds: ["e_gate"], 
// pendingExtraAmounts: { "e_gate": 200 } 
// }

    const isLive = process.env.SSLCOMMERZ_IS_LIVE === "true";
    const sslGatewayUrl = isLive
      ? "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
      : "https://sandbox.sslcommerz.com/gwprocess/v4/api.php";

    const fields = [
      `store_id=${storeId}`,
      `store_passwd=${encodeURIComponent(storePass)}`,
      `total_amount=${totalAmount.toFixed(2)}`, // "1400.00" (toFixed(2))
      `currency=BDT`,
      `tran_id=${tranId}`,
      `success_url=${BACKEND}/payment/success`,
      `fail_url=${BACKEND}/payment/failed`,
      `cancel_url=${BACKEND}/payment/cancel`,
      `ipn_url=${BACKEND}/api/payments/callback`,
      `product_name=Society+Maintenance+Dues`,
      `product_category=Membership`,
      `product_profile=general`,
      `shipping_method=NO`,
      `num_of_item=${Math.max(
        selectedMonthly.length + selectedExtra.length,
        1,
      )}`,  //Math.max(2 + 1, 1) = 3 ; if only advance Payment then it will be 1
      `cus_name=${encodeURIComponent(member.name)}`,
      `cus_email=${encodeURIComponent(member.email)}`,
      `cus_phone=${encodeURIComponent(member.phone || "")}`,
      `cus_add1=${encodeURIComponent(member.presentAddress || "Dhaka")}`,
      `cus_city=Dhaka`,
      `cus_country=Bangladesh`,
    ].join("&");

    const sslResponse = await axiosLib.post(sslGatewayUrl, fields, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 15000,
    });
    // sends form data to SSLCommerz with a 15-second timeout

// sslResponse = {
//   status: 200,
//   statusText: "OK",
//   headers: { /* HTTP response headers */ },
//   data: {
//     status: "SUCCESS",
//     failedreason: "",
//     sessionkey: "9A8B7C6D5E4F3A2B1C0D9E8F7A6B5C4D",
//     gw: {
//       visa: "https://sandbox.sslcommerz.com/gwprocess/v4/image/gw/visa.png",
//       master: "https://sandbox.sslcommerz.com/gwprocess/v4/image/gw/master.png",
//       amex: "https://sandbox.sslcommerz.com/gwprocess/v4/image/gw/amex.png",
//       internetbanking: "https://sandbox.sslcommerz.com/gwprocess/v4/image/gw/dbbl.png",
//       mobilebanking: "https://sandbox.sslcommerz.com/gwprocess/v4/image/gw/bkash.png"
//     },
//     redirectGatewayURL: "https://sandbox.sslcommerz.com/gwprocess/v4/gw.php?Q=PAY&SESSIONKEY=9A8B7C6D5E4F3A2B1C0D9E8F7A6B5C4D",
//     directPaymentURLBank: "",
//     directPaymentURLCard: "",
//     directPaymentURL: "",
//     redirectGatewayURLFailed: "",
//     GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/testcde9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d",
//     storeBanner: "",
//     storeLogo: "",
//     store_name: "Your Society Store",
//     desc: [
//       /* পেমেন্ট মেথডগুলোর বিস্তারিত তালিকা */
//     ],
//     is_direct_pay_enable: "0"
//   }
// }



// if session failed then sslResponse will be
// {
//   status: 200,
//   statusText: "OK",
//   data: {
//     status: "FAILED",
//     failedreason: "Store Credential Error Or Store is De-active",
//     sessionkey: "",
//     GatewayPageURL: ""
//   }
// }

    if (
      sslResponse.data.status !== "SUCCESS" ||
      !sslResponse.data.GatewayPageURL
    ) {
      await Payment.findOneAndUpdate(
        { _id: payment._id, status: "pending" },
        { $set: { status: "failed" } },
      );

      console.error("[Payment] SSLCommerz session rejected:", {
        tranId,
        status: sslResponse.data.status,
        reason: sslResponse.data.failedreason,
      });

      return res.status(400).json({
        success: false,
        message:
          sslResponse.data.failedreason ||
          "Payment gateway rejected the request",
      });
    }

    gatewayUrl = sslResponse.data.GatewayPageURL;

    return res.status(200).json({
      success: true,
      url: gatewayUrl,
      paymentId: String(payment._id),
    });

//     {
//   "success": true,
//   "url": "https://sandbox.sslcommerz.com/...",
//   "paymentId": "65f300000000000000001111"
// }


  } catch (error) {
    // Database-level one-active-payment protection.
    if (error?.code === 11000 && error?.keyPattern?.member) {
      return res.status(409).json({
        success: false,
        message:
          "You already have a payment in progress. Please complete it or wait for the current payment to finish.",
      });
    }

    // The member never received a checkout URL, so they cannot pay this
    // session. Mark it failed so it does not lock them out. The status
    // filter means a payment that already moved on is never touched.
    // The document is NOT deleted — failed payments stay as history.
    if (payment && !gatewayUrl) {
      try {
        await Payment.updateOne(
          { _id: payment._id, status: "pending" },
          { $set: { status: "failed" } },
        );
      } catch (cleanupError) {
        console.error(
          "[Payment] Could not mark session failed:",
          cleanupError.message,
        );
      }
    }

    console.error("createPaymentSession error:", error.message, {
      gatewayHttpStatus: error.response?.status,
    });

    return res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

// ─── POST /api/payments/callback (SSLCommerz IPN) ────────────────────────────
// PUBLIC route: nothing in the request body is trusted.
// The only state change allowed is pending -> verified, performed with an
// atomic conditional update, after SSLCommerz's validation API confirms
// the transaction ID, amount and currency.
//
// Anything else (failed/cancelled/invalid) is logged and ignored here.
// Abandoned or failed sessions are cleaned up by the stale-pending expiry
// (paymentJobs) or by an admin Reject.
// The logic lives in sslCommerzService.recordGatewayConfirmation, shared
// with the /payment/success redirect (backup channel if the IPN is lost).

export const paymentCallback = async (req, res) => {
  const { tran_id, status, val_id } = req.body ?? {};

  try {
    const { result, httpStatus } = await recordGatewayConfirmation({
      tranId: tran_id,
      status,
      valId: val_id,
      source: "IPN",
    });
    return res.status(httpStatus).send(result);
  } catch (error) {
    console.error(`[IPN] Unhandled error for tran_id ${tran_id}:`, error.message);
    return res.status(500).send("ERROR");
  }
};
