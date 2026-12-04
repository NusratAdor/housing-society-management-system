// server/middleware/errorHandler.js
// Central error handler. Every thrown error / next(error) ends up here.
// Keep it LAST in server.js, after all routes and the /api 404.
//
// CHANGE (production fix): database-unavailable errors now return 503
// instead of 500, so the client can tell "try again later" apart from a bug.

const DUPLICATE_MESSAGES = {
  membershipNo: "This membership number already exists.",
  email: "This email is already registered.",
  clerkUserId: "A profile already exists for this account.",
};

// MongoDB driver errors that mean "database not reachable right now".
const DB_UNAVAILABLE_ERRORS = new Set([
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoNotConnectedError",
]);

export const errorHandler = (err, req, res, next) => {
  // Response already started (e.g. a PDF/CSV stream): let Express close it.
  if (res.headersSent) return next(err);

  // Our httpError and body-parser errors (bad JSON 400, too large 413)
  // carry statusCode. Clerk/Mongo errors do not, so they become 500.
  const isOurError = Number.isInteger(err.statusCode);

  let status = Number(err.statusCode) || 500;
  let message = err.message;

  if (err.name === "MulterError" || err.message === "Only CSV files are allowed") {
    status = 400;
  } else if (err.name === "ValidationError") {
    status = 400;
    message = "Invalid data";
  } else if (err.name === "CastError") {
    status = 400;
    message = "Invalid ID";
  } else if (err.code === 11000) {
    status = 409;
    const field = Object.keys(err.keyPattern || {})[0];
    message = DUPLICATE_MESSAGES[field] || "This record already exists.";
  } else if (DB_UNAVAILABLE_ERRORS.has(err.name)) {
    status = 503;
  }

  if (!Number.isInteger(status) || status < 400 || status > 599) status = 500;

  // 5xx = our side: log everything (with stack), hide details from the user.
  if (status >= 500) {
    console.error(`[${req.method} ${req.originalUrl}] user=${req.clerkUserId || "-"}`, err);
    message =
      status === 503
        ? "Service temporarily unavailable. Please try again shortly."
        : "Server error";
  } else if (!isOurError) {
    console.warn(`[${req.method} ${req.originalUrl}] ${err.name}: ${err.message}`);
  }

  return res.status(status).json({ success: false, message });
};
