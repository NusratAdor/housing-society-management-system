// server/controllers/feeController.js
//
// HTTP layer only: reads req, calls the fee services, sends res.
// The rules and transactions live in services/feeChangeService.js.
//   - PUT  /monthly-fee: new fee from a chosen month (current-if-unbilled
//     or up to 5 years ahead), with its audit in one transaction.
//   - DELETE /fee-history/:id: cancel a change whose month has not started.
//   - Members get one broadcast notice after commit (idempotent).

import { getCurrentFee, getFeeForMonth } from "../services/feeService.js";
import {
  parseEffectiveMonth,
  scheduleFeeChange,
  cancelScheduledFeeChange,
  getFeeHistoryWithStatus,
} from "../services/feeChangeService.js";
import {
  notifyFeeChanged,
  notifyFeeChangeCancelled,
} from "../services/paymentNotificationService.js";
import { isWholeTaka } from "../utils/money.js";
import { MAX_MONTHLY_FEE } from "../configs/paymentConfig.js";

const MONTH_NAMES = [
  "", "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthName = ({ month, year }) => `${MONTH_NAMES[month]} ${year}`;


// ─── GET /api/settings/monthly-fee ───────────────────────────────────────────

export const getMonthlyFee = async (req, res) => {
  try {
    const fee = await getCurrentFee();
    // fee = 500 
    return res.status(200).json({ success: true, monthlyFee: fee });
  } catch (error) {
    console.error("getMonthlyFee error:", error.message);
    return res.status(503).json({
      success: false,
      message: "Fee not yet configured. Please contact the administrator.",
    });
  }
};

// {
//   "success": true,
//   "monthlyFee": 500
// }

// ─── GET /api/settings/fee-history ───────────────────────────────────────────

export const getFeeHistoryHandler = async (req, res) => {
  try {
    const history = await getFeeHistoryWithStatus();
    return res.status(200).json({ success: true, history });
  } catch (error) {
    console.error("getFeeHistory error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "history": [
//     { "amount": 600, "effectiveFrom": "2027-01-01", ... },
//     { "amount": 500, "effectiveFrom": "2026-07-01", ... },
//     { "amount": 300, "effectiveFrom": "2020-01-01", ... }
//   ]
// }






// ─── PUT /api/settings/monthly-fee ───────────────────────────────────────────
// Body: amount (required), effectiveMonth "YYYY-MM" (required), reason (optional)
// The fee starts on the 1st of effectiveMonth. Rules: feeChangeService.js.
//   { "amount": 400, "effectiveMonth": "2028-01", "reason": "AGM decision" }

export const updateMonthlyFee = async (req, res) => {
  try {
    const { amount, reason, effectiveMonth } = req.body ?? {};
    const newAmount = Number(amount);

    if (!isWholeTaka(newAmount) || newAmount < 1 || newAmount > MAX_MONTHLY_FEE) {
      return res.status(400).json({
        success: false,
        message: `Amount must be a whole number of taka from 1 to ${MAX_MONTHLY_FEE}`,
      });
    }

    const month = parseEffectiveMonth(effectiveMonth);
    if (month.error) return res.status(400).json({ success: false, message: month.error });

    const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 500) : "";

    let result;
    try {
      result = await scheduleFeeChange({
        amount: newAmount,
        reason: cleanReason,
        effectiveMonth: month,
        createdBy: req.clerkUserId,
      });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      throw error;
    }

    const { record, previousFee } = result;

    // After commit, best-effort (idempotent). Not for the very first fee.
    if (previousFee !== null) {
      await notifyFeeChanged({
        recordId: record._id,
        previousFee,
        newFee: record.amount,
        effectiveFrom: record.effectiveFrom,
      });
    }

    return res.status(201).json({
      success: true,
      monthlyFee: record.amount,
      effectiveFrom: record.effectiveFrom,
      message: `Fee set to ৳${record.amount} from ${monthName(month)}`,
    });
  } catch (error) {
    console.error("updateMonthlyFee error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── DELETE /api/settings/fee-history/:id ────────────────────────────────────
// Cancels a scheduled change whose month has not started. Body: reason (optional)

export const cancelFeeChange = async (req, res) => {
  try {
    let result;
    try {
      result = await cancelScheduledFeeChange({
        id: req.params.id,
        reason: req.body?.reason,
        cancelledBy: req.clerkUserId,
      });
    } catch (error) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ success: false, message: error.message });
      }
      throw error;
    }

    const { record, previousFee, feeAfter } = result;

    // Members were told about this change only if it changed the fee.
    if (previousFee !== null && previousFee !== record.amount) {
      await notifyFeeChangeCancelled({
        recordId: record._id,
        cancelledFee: record.amount,
        feeAfter,
        effectiveFrom: new Date(record.effectiveFrom),
      });
    }

    return res.status(200).json({
      success: true,
      message: `Scheduled change to ৳${record.amount} cancelled. The fee from that month is ৳${feeAfter}.`,
    });
  } catch (error) {
    console.error("cancelFeeChange error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── GET /api/settings/fee-for-month ─────────────────────────────────────────

export const getFeeForMonthHandler = async (req, res) => {
  try {
    const month = parseInt(req.query.month, 10);
    const year  = parseInt(req.query.year,  10);

    if (!month || month < 1 || month > 12) {
      return res.status(400).json({
        success: false,
        message: "month must be between 1 and 12",
      });
    }

    if (!year || year < 2000 || year > 2100) {
      return res.status(400).json({
        success: false,
        message: "year must be between 2000 and 2100",
      });
    }

    const fee = await getFeeForMonth(month, year);

    return res.status(200).json({ success: true, month, year, fee });
  } catch (error) {
    console.error("getFeeForMonth error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// {
//   "success": true,
//   "month": 10,
//   "year": 2026,
//   "fee": 500
// }