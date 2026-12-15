// server/routes/feeRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { isAdmin } from "../middleware/adminMiddleware.js";
import {
  getMonthlyFee,
  getFeeHistoryHandler,
  updateMonthlyFee,
  getFeeForMonthHandler,
  cancelFeeChange,
} from "../controllers/feeController.js";

const router = express.Router();

// ── Public ────────────────────────────────────────────────────────────────────
// Member dashboard reads this to display the current monthly fee
router.get("/monthly-fee", getMonthlyFee);

// ── Admin only ────────────────────────────────────────────────────────────────
router.get("/fee-history",     protect, isAdmin, getFeeHistoryHandler);
router.put("/monthly-fee",     protect, isAdmin, updateMonthlyFee);
router.delete("/fee-history/:id", protect, isAdmin, cancelFeeChange);

// Dev/testing utility — verify fee lookup correctness
// Example: GET /api/settings/fee-for-month?month=3&year=2025
router.get("/fee-for-month",   protect, isAdmin, getFeeForMonthHandler);


export default router;