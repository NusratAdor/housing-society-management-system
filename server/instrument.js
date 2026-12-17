// server/instrument.js
//
// Error monitoring (Sentry). Imported FIRST in server.js.
//
// - Off unless SENTRY_DSN is set (local development sends nothing).
// - Errors only, no performance tracing (stays inside the free plan).
// - Captures: unhandled errors/rejections, every console.error(...) in the
//   app (cron jobs, email queue, controllers) and server errors from the
//   central error handler. console.error(msg, error) sends the full stack.
// - Privacy: no request bodies, cookies or auth headers are sent, and email
//   addresses / phone numbers in messages are masked before sending.
import "dotenv/config";
import * as Sentry from "@sentry/node";

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /\+?\d[\d\s-]{8,}\d/g;

// "Payment for user@x.com (+8801711111111) failed"
//   -> "Payment for [email] ([phone]) failed"
export const maskPersonalData = (text) =>
  typeof text === "string"
    ? text.replace(EMAIL_RE, "[email]").replace(PHONE_RE, "[phone]")
    : text;

export const scrubEvent = (event) => {
  if (event.request) {
    delete event.request.data;
    delete event.request.cookies;
    if (event.request.headers) {
      delete event.request.headers.authorization;
      delete event.request.headers.cookie;
    }
  }
  if (event.message) event.message = maskPersonalData(event.message);
  for (const exception of event.exception?.values ?? []) {
    exception.value = maskPersonalData(exception.value);
  }
  // captureConsole keeps the raw console arguments here; the message and
  // stack above are enough, so drop them instead of risking personal data.
  if (event.extra) delete event.extra.arguments;
  return event;
};

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT || "development",
    sendDefaultPii: false,
    integrations: [Sentry.captureConsoleIntegration({ levels: ["error"] })],
    beforeSend: scrubEvent,
  });
  console.info(`[Sentry] Error monitoring on (${process.env.SENTRY_ENVIRONMENT || "development"})`);
}
