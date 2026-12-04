// server/middleware/adminMiddleware.js
// Confirms the authenticated user has role "admin" AND is still an
// active member. A removed admin keeps the Member document (soft delete)
// but loses admin power.
//
// The ADMIN_CLERK_ID env-variable shortcut has been intentionally removed:
// every admin is a real Member document with role "admin".
//
// FIX (production): errors now go to the central errorHandler (next(error))
// instead of a separate local 500, so DB outages are reported consistently.

import Member from "../models/Member.js";

export const isAdmin = async (req, res, next) => {
  try {
    const { clerkUserId } = req;

    if (!clerkUserId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const member = req.member ?? await Member.findOne({ clerkUserId });

    if (!member || member.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Access denied — admin permission required",
      });
    }

    if (member.status !== "active") {
      return res.status(403).json({
        success: false,
        message: "This account has been removed and no longer has admin access.",
      });
    }

    req.member = member;
    next();
  } catch (error) {
    next(error);
  }
};
