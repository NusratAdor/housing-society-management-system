// server/middleware/authMiddleware.js
// protect attaches req.member (Member, any status) and req.staff (ACTIVE
// StaffAccount) for the signed-in Clerk user.
//
// FIX (production): business rule — a Member (including Admin) can never be
// staff, and staff can never be a Member. If one Clerk user somehow has both,
// the request is refused instead of silently giving both sets of powers.
// Registration and staff activation also block this at the source; this is
// the last safety net.

import Member from "../models/Member.js";
import StaffAccount from "../models/StaffAccount.js";

export const protect = async (req, res, next) => {
  const userId = req.auth()?.userId;

  if (!userId) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }

  req.clerkUserId = userId;

  try {
    const [member, staff] = await Promise.all([
      Member.findOne({ clerkUserId: userId }).select("-__v"),
      StaffAccount.findOne({ clerkUserId: userId, active: true }).select("-__v"),
    ]);

    if (member && staff) {
      console.error(
        `[SECURITY] Clerk user ${userId} has both a Member (${member.membershipNo}) ` +
          `and an active StaffAccount (${staff.role}). Access refused.`,
      );
      return res.status(403).json({
        success: false,
        message: "Account configuration conflict. Please contact the Society office.",
      });
    }

    if (member) req.member = member;
    if (staff) req.staff = staff;

    return next();
  } catch (error) {
    return next(error); // DB problem = 500/503 via errorHandler, not 401
  }
};
