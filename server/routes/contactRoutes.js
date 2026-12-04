// server/routes/contactRoutes.js
import express from "express";
import rateLimit from "express-rate-limit";
import { submitContactMessage } from "../controllers/contactController.js";

const router = express.Router();

// Public endpoint, so it gets its own tight limit: 5 messages per IP per hour.
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many messages sent. Please try again later.",
  },
});

// Contact emails go straight to Resend (not through the email queue), so they
// share Resend's daily quota with payment receipts. Per-IP limits don't stop
// a spammer with many IPs, so the TOTAL is capped too: 10 per day matches
// the headroom the queue leaves (EMAIL_DAILY_CAP 90 of Resend's 100).
// Receipts always win over contact messages.
const contactDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 10,
  keyGenerator: () => "contact-form-total",
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message:
      "The contact form has reached today's limit. Please try again tomorrow or contact the office directly.",
  },
});

router.post("/", contactLimiter, contactDailyLimiter, submitContactMessage);

export default router;