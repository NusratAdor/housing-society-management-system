// server/routes/paymentRedirects.js
//
// SSLCommerz sends the member's browser here after checkout.
// Accept both GET and POST — GET for browser back-navigation,
// POST for the SSLCommerz redirect after payment completion.
//
// CHANGE (this pass): /success is now a BACKUP confirmation channel.
// SSLCommerz POSTs tran_id / val_id / status here. We run the exact same
// verification as the IPN (recordGatewayConfirmation): nothing in the body
// is trusted, the gateway's validation API decides, and repeating it is
// harmless. So if the IPN never arrives (server asleep, network error), a
// paid payment still reaches "verified" instead of silently expiring.
// The member is ALWAYS redirected, even if verification fails — the IPN can
// still record it later.

import express from "express";
import { recordGatewayConfirmation } from "../services/sslCommerzService.js";

const router = express.Router();

router.all("/success", async (req, res) => {
  const { tran_id, status, val_id } = req.body ?? {};

  if (req.method === "POST" && tran_id) {
    try {
      await recordGatewayConfirmation({
        tranId: tran_id,
        status,
        valId: val_id,
        source: "REDIRECT",
      });
    } catch (error) {
      console.error("[REDIRECT] Could not record gateway confirmation:", error.message);
    }
  }

  console.info("[Payment] SSLCommerz redirected to /payment/success");
  res.redirect(`${process.env.FRONTEND_URL}/dashboard?payment_status=VALID`);
});

router.all("/failed", (req, res) => {
  console.info("[Payment] SSLCommerz redirected to /payment/failed");
  res.redirect(`${process.env.FRONTEND_URL}/dashboard?payment_status=FAILED`);
});

router.all("/cancel", (req, res) => {
  console.info("[Payment] SSLCommerz redirected to /payment/cancel");
  res.redirect(`${process.env.FRONTEND_URL}/dashboard?payment_status=CANCEL`);
});

export default router;
