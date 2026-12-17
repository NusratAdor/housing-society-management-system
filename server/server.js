// server.js
//
// CHANGE (config/server audit, 2026-12-04):
//   - Rate limiting: ONE limiter, keyed per signed-in user (Clerk userId) and
//     per IP only for anonymous traffic. Many members share one mobile-carrier
//     IP (CGNAT), so a pure per-IP limit could block a whole group of honest
//     members. The old memberLimiter (600/10 min) was looser than the global
//     one (300/15 min), so it could never trigger: removed.
//   - CORS: localhost:5173 is allowed only outside production.
//   - /test routes removed (owner: not needed). Delete routes/testRoutes.js.
//   - Supabase: the client is created once when configs/connectSupabase.js is
//     imported (noticeController). The extra connectSupabase() call here made
//     a second, unused client: removed.
//   - Graceful shutdown on SIGTERM/SIGINT (deploys/restarts): stop accepting
//     requests, let in-flight ones finish, close MongoDB, exit.
// Error monitoring first, so it is active before anything else runs.
import "./instrument.js";
import * as Sentry from "@sentry/node";
import express from "express";
import mongoose from "mongoose";
import "dotenv/config";
import cors from "cors";
import connectDB from "./configs/db.js";
import { clerkMiddleware, getAuth } from "@clerk/express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import helmet from "helmet";
import clerkWebhooks from "./controllers/clerkWebhooks.js";
import runDailyJobs from "./jobs/paymentJobs.js";
import memberRouter from "./routes/memberRoutes.js";
import adminRouter from "./routes/adminRoutes.js";
import notificationRouter from "./routes/notificationRoutes.js";
import noticeRouter from "./routes/noticeRoutes.js";
import connectCloudinary from "./configs/cloudinary.js";
import galleryRoutes from "./routes/galleryRoutes.js";
import eventRoutes from "./routes/eventRoutes.js";
import faqRoutes from "./routes/faqRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import committeeRoutes from "./routes/committeeRoutes.js";
import committeeDocumentRoutes from "./routes/committeeDocumentRoutes.js";
import announcementRoutes from "./routes/announcementRoutes.js";

import paymentRedirects from "./routes/paymentRedirects.js";

import chargeRoutes from "./routes/chargeRoutes.js";
import feeRoutes from "./routes/feeRoutes.js";

import reportRoutes from "./routes/reportRoutes.js";

import staffRoutes from "./routes/staffRoutes.js";
import superAdminRoutes from "./routes/superAdminRoutes.js";

import serviceRequestRoutes from "./routes/serviceRequestRoutes.js";

import contactRoutes from "./routes/contactRoutes.js";

// FIX: the central error handler (was written but never mounted).
import { errorHandler } from "./middleware/errorHandler.js";

// Fail fast: a missing env var or an unreachable database stops the process
// with a clear error before it accepts any request.
await connectDB();
connectCloudinary();
runDailyJobs();

const app = express();
app.set("trust proxy", 1);

app.use(helmet());
app.use(
  cors({
    origin: [
      process.env.FRONTEND_URL,
      ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173"]),
    ].filter(Boolean),
    exposedHeaders: ["Content-Disposition"],
  })
);

// Health check for uptime monitoring (Sentry Uptime, Coolify). Public, cheap,
// before auth and the rate limiter. Says only whether the API and the
// database are up: 200 {"status":"ok"} or 503 {"status":"unavailable"}.
app.get("/health", (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.set("Cache-Control", "no-store");
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? "ok" : "unavailable" });
});

// Clerk webhook — must be mounted before express.json() so
// verifyWebhook() receives the raw request body.
// Keep this endpoint outside the generic application rate limiter;
// webhook delivery is handled separately from normal API traffic.
app.post(
  "/api/clerk",
  express.raw({ type: "application/json" }),
  clerkWebhooks
);

// ── Normal body parsers — everything else in the app uses these ────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// FIX: removed the `onError` option — @clerk/express does not support it,
// so it never ran (and would have leaked error.message to clients).
app.use(clerkMiddleware());

// Per signed-in user: 600 requests / 15 min (~40/min; a dashboard load is ~10).
// Anonymous (public pages, gateway callbacks) per IP: 300 / 15 min.
// getAuth() only reads what clerkMiddleware already verified (no network call).
const RATE_WINDOW_MS = 15 * 60 * 1000;
const USER_LIMIT = 600;
const ANONYMOUS_IP_LIMIT = 300;

const apiLimiter = rateLimit({
  windowMs: RATE_WINDOW_MS,
  limit: (req) => (getAuth(req).userId ? USER_LIMIT : ANONYMOUS_IP_LIMIT),
  keyGenerator: (req) => {
    const { userId } = getAuth(req);
    return userId ? `user:${userId}` : `ip:${ipKeyGenerator(req.ip)}`;
  },
  message: { success: false, message: "Too many requests. Please try again later." },
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
app.use(apiLimiter);

app.get("/", (req, res) => res.send("GOHS API is running smoothly!"));

app.use("/api/staff", staffRoutes);
app.use("/api/super-admin", superAdminRoutes);

app.use("/api/members", memberRouter);
app.use("/api/admin", adminRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/notices", noticeRouter);
app.use("/api/gallery", galleryRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/faqs", faqRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/committee", committeeRoutes);
app.use("/api/committee-documents", committeeDocumentRoutes);
app.use("/api/announcements", announcementRoutes);

app.use("/api/charges", chargeRoutes);
app.use("/api/settings", feeRoutes);
app.use("/api/reports", reportRoutes);

app.use("/api/service-requests", serviceRequestRoutes);

app.use("/payment", paymentRedirects);

app.use("/api", (req, res) => {
  return res.status(404).json({
    success: false,
    message: "Not found",
  });
});

// FIX: one central error handler, always last.
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

// Graceful shutdown (deploy / restart sends SIGTERM). Money operations are
// already safe on a hard kill (transactions roll back, emails carry an
// idempotency key); this lets in-flight requests finish instead of the
// client seeing a dropped connection. Forced exit after 10 s.
const shutdown = (signal) => {
  console.info(`${signal} received — shutting down`);
  setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    await mongoose.connection.close().catch(() => {});
    await Sentry.close(2000).catch(() => {}); // send any queued error reports
    process.exit(0);
  });
};
process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));
