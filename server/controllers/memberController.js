// server/controllers/memberController.js
//
// When a member claims a seat with a paidThroughMonth set,
// memberSeatService.generateBackdatedCharges creates real, correctly-dated
// MonthlyCharge records catching them up to the present month. Any one-off
// amount owed outside monthly dues is added afterward via the existing
// custom-charges admin feature, unchanged.
//
// FIXES (production):
//   - createMemberProfile refuses a Clerk user / email that is active staff
//     (rule: staff can never be a Member).
//   - updateOwnProfile uses the SAME validation helpers as registration
//     (nominee email format, length limits, plot rules, duplicate plots).
//     Bad input is now a 400, never a 500.
//   - requestAdmin no longer sends raw internal error text to the client.

import Member from "../models/Member.js";
import MemberSeat from "../models/MemberSeat.js";
import StaffAccount from "../models/StaffAccount.js";
import {
  updateOwnMemberProfile,
  findMemberByClerkId,
  requestAdminAccess,
} from "../services/memberService.js";
import { generateBackdatedCharges } from "../services/memberSeatService.js";
import { createOpeningCreditDeposit } from "../services/openingCreditService.js";
import { reconcileMemberCredit } from "../services/creditService.js";
import { normalizePhone } from "../utils/phoneUtils.js";
import { clerkClient } from "@clerk/express";
import { writeAuditLog } from "../services/auditService.js";
import { runInTransactionWithRetry } from "../utils/transactionRetry.js";
import { httpError } from "../utils/httpError.js";

import {
  cleanText,
  normalizeOptionalEmail,
  normalizeMembershipNo,
  normalizePlots,
} from "../utils/memberValidation.js";

// ── createMemberProfile ───────────────────────────────────────────────────────
// No try/catch on purpose: Express 5 forwards thrown errors (httpError 400/409,
// DB errors) to the central errorHandler.

export const createMemberProfile = async (req, res) => {
  const {
    name,
    phone,
    designation,
    permanentAddress,
    presentAddress,
    membershipNo,
    plots,
    nominee,
  } = req.body ?? {}; // email is deliberately NOT read: it comes from Clerk below

  const { clerkUserId } = req;

  // ── Request validation (no database yet). Each failure throws a 400. ──
  if (!clerkUserId) throw httpError(400, "User ID missing");

  // Fast, friendly refusal for a signed-in staff account (re-checked in the
  // transaction below).
  if (req.staff) {
    throw httpError(409, "Staff accounts cannot register as society members.");
  }

  // normalizePhone never throws: it returns "" for invalid input.
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) throw httpError(400, "Invalid phone number");

  const cleanMembership = normalizeMembershipNo(membershipNo);
  if (!cleanMembership) {
    throw httpError(
      400,
      "Membership number is required (digits only, cannot be 0)",
    );
  }

  const cleanName = cleanText(name, 50);
  if (!cleanName) throw httpError(400, "Name is required");

  const cleanDesignation = cleanText(designation, 50);
  if (!cleanDesignation) {
    throw httpError(400, "Designation is required");
  }

  const cleanPermanentAddress = cleanText(permanentAddress, 100);
  if (!cleanPermanentAddress) {
    throw httpError(400, "Permanent address is required");
  }

  const cleanPresentAddress = cleanText(presentAddress, 100);
  if (!cleanPresentAddress) {
    throw httpError(400, "Present address is required");
  }

  const plotResult = normalizePlots(plots);
  if (plotResult.error) throw httpError(400, plotResult.error);
  const normalizedPlots = plotResult.plots;

  const nomineeName = cleanText(nominee?.name, 50);
  const normalizedNomineePhone = normalizePhone(nominee?.phone);
  // Nominee name and phone are required; the email is optional.
  const nomineeEmailResult = normalizeOptionalEmail(nominee?.email);

  if (!nomineeName) throw httpError(400, "Nominee name is required (maximum 50 characters)");
  if (!normalizedNomineePhone) throw httpError(400, "Invalid nominee phone number");
  if (nomineeEmailResult.error) throw httpError(400, "Invalid nominee email");
  const nomineeEmail = nomineeEmailResult.email;

  // ── Email comes from Clerk (verified), never from the request body ──
  // Network call, so it runs OUTSIDE the transaction.
  const clerkUser = await clerkClient.users.getUser(clerkUserId);
  const primaryEmail = clerkUser.emailAddresses.find(
    (e) => e.id === clerkUser.primaryEmailAddressId,
  );

  if (!primaryEmail || primaryEmail.verification?.status !== "verified") {
    throw httpError(400, "Please verify your email address before registering.");
  }
  const verifiedEmail = primaryEmail.emailAddress.trim().toLowerCase();

  // ── One transaction: member + seat claim + backdated charges +
  //    opening credit + audit. All or nothing. ──
  // The callback may run again after a transient conflict, so it must hold
  // only database work.
  let needsCreditSettle = false;
  const member = await runInTransactionWithRetry(async (session) => {
    needsCreditSettle = false; // the callback may run again after a conflict
    // Rule: staff can never be a Member (by Clerk account OR by email,
    // which also covers a pending staff invite for this email).
    const staffConflict = await StaffAccount.exists({
      active: true,
      $or: [{ clerkUserId }, { email: verifiedEmail }],
    }).session(session);

    if (staffConflict) {
      throw httpError(409, "This account or email belongs to a staff account and cannot register as a member.");
    }

    const existingMember = await Member.findOne({ clerkUserId }).session(session);

    // A removed member must never be silently resurrected.
    if (existingMember) {
      throw httpError(
        409,
        existingMember.status === "removed"
          ? "This account has been removed. Please contact the admin."
          : "Profile already exists. Please use your profile page to make changes.",
      );
    }

    // membershipNo alone is NOT enough: both it and the registered phone
    // must match the admin-provisioned seat.
    const seat = await MemberSeat.findOne({
      membershipNo: cleanMembership,
      registeredPhone: normalizedPhone,
      isRetired: false,
    }).session(session);

    if (!seat) {
      throw httpError(
        400,
        "Membership number and registered phone number do not match our records. Please contact the admin.",
      );
    }

    if (seat.isClaimed && seat.claimedByClerkId !== clerkUserId) {
      throw httpError(
        400,
        "This membership number has already been registered. Contact admin if this is an error.",
      );
    }

    const existingMembership = await Member.findOne({
      membershipNo: cleanMembership,
    }).session(session);

    if (existingMembership && existingMembership.clerkUserId !== clerkUserId) {
      throw httpError(400, "Membership number already in use");
    }

    const [created] = await Member.create(
      [
        {
          clerkUserId,
          name: cleanName,
          email: verifiedEmail,
          profileImageUrl: clerkUser.hasImage ? clerkUser.imageUrl : null,
          phone: normalizedPhone,
          designation: cleanDesignation,
          permanentAddress: cleanPermanentAddress,
          presentAddress: cleanPresentAddress,
          membershipNo: cleanMembership,
          plots: normalizedPlots,
          nominee: {
            name: nomineeName,
            phone: normalizedNomineePhone,
            ...(nomineeEmail ? { email: nomineeEmail } : {}),
          },
          role: "member",
          pendingAdmin: false,
          status: "active",
        },
      ],
      { session },
    );

    // Atomic claim: only succeeds if the seat is still unclaimed.
    const now = new Date();
    const claimedSeat = await MemberSeat.findOneAndUpdate(
      { _id: seat._id, isClaimed: false, isRetired: false },
      {
        $set: {
          isClaimed: true,
          claimedByClerkId: clerkUserId,
          claimedAt: now,
          joinDate: now,
        },
      },
      { new: true, session },
    );

    if (!claimedSeat) {
      throw httpError(
        409,
        "This membership seat was claimed by another request. Please try again.",
      );
    }

    // seat.paidThroughMonth stays untouched: historical provisioning data.
    const backfill = await generateBackdatedCharges({
      memberId: created._id,
      paidThroughMonth: seat.paidThroughMonth,
      session,
    });

    // Advance paid at the office becomes normal credit, once. The seat was
    // claimed atomically above, so this runs at most once per seat.
    const openingCredit = claimedSeat.openingCredit || 0;
    if (openingCredit > 0) {
      await createOpeningCreditDeposit({ memberId: created._id, amount: openingCredit, session });
      needsCreditSettle = backfill.created > 0;
    }

    // The registered phone is a credential, so it is NOT written to the audit log.
    await writeAuditLog({
      action: "MEMBER_REGISTERED",
      performedBy: clerkUserId,
      targetId: created._id,
      description:
        `Member ${created.name} (${cleanMembership}) registered and claimed their seat` +
        (openingCredit > 0 ? `; opening credit ৳${openingCredit} carried over` : ""),
      after: { membershipNo: cleanMembership, status: "active" },
      metadata: {
        paidThroughMonth: seat.paidThroughMonth,
        backdatedMonths: backfill.created,
        openingCredit,
      },
      session,
      required: true,
    });

    return created;
  });

  // Back-dated months and opening credit both exist (member registered after
  // the office cut-over month): settle them now so the dashboard is right at
  // once. Its own transaction; if it fails, the hourly credit sweep settles it.
  if (needsCreditSettle) {
    try {
      await reconcileMemberCredit(member._id, { notify: false });
    } catch (error) {
      console.error(`[Register] Opening credit settle deferred for ${member._id}:`, error.message);
    }
  }

  return res.status(201).json({ success: true, message: "Profile created", member });
};

// ── updateOwnProfile ──────────────────────────────────────────────────────────
// Only these fields are ever written (whitelist). Identity / role / status
// fields in the body are ignored.

const badRequest = (res, message) =>
  res.status(400).json({ success: false, message });

export const updateOwnProfile = async (req, res) => {
  try {
    const { clerkUserId } = req;

    const {
      name,
      designation,
      permanentAddress,
      presentAddress,
      plots,
      nominee,
    } = req.body ?? {};

    const cleanName = cleanText(name, 50);
    if (!cleanName) return badRequest(res, "Name is required (maximum 50 characters)");

    const cleanDesignation = cleanText(designation, 50);
    if (!cleanDesignation) return badRequest(res, "Designation is required (maximum 50 characters)");

    const cleanPermanentAddress = cleanText(permanentAddress, 100);
    if (!cleanPermanentAddress) {
      return badRequest(res, "Permanent address is required (maximum 100 characters)");
    }

    const cleanPresentAddress = cleanText(presentAddress, 100);
    if (!cleanPresentAddress) {
      return badRequest(res, "Present address is required (maximum 100 characters)");
    }

    const plotResult = normalizePlots(plots);
    if (plotResult.error) return badRequest(res, plotResult.error);

    const nomineeName = cleanText(nominee?.name, 50);
    if (!nomineeName) return badRequest(res, "Nominee name is required (maximum 50 characters)");

    const normalizedNomineePhone = normalizePhone(nominee?.phone);
    if (!normalizedNomineePhone) return badRequest(res, "Invalid nominee phone number");

    const nomineeEmailResult = normalizeOptionalEmail(nominee?.email);
    if (nomineeEmailResult.error) return badRequest(res, "Invalid nominee email");
    const nomineeEmail = nomineeEmailResult.email;

    const updatedMember = await updateOwnMemberProfile(clerkUserId, {
      name: cleanName,
      designation: cleanDesignation,
      permanentAddress: cleanPermanentAddress,
      presentAddress: cleanPresentAddress,
      plots: plotResult.plots,
      nominee: {
        name: nomineeName,
        phone: normalizedNomineePhone,
        ...(nomineeEmail ? { email: nomineeEmail } : {}),
      },
    });

    if (!updatedMember) {
      return res.status(404).json({
        success: false,
        message: "Active member profile not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated successfully",
      member: updatedMember,
    });
  } catch (error) {
    if (error.name === "ValidationError") {
      return badRequest(res, "Invalid data");
    }
    console.error("updateOwnProfile error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ── getMemberProfile ──────────────────────────────────────────────────────────

export const getMemberProfile = async (req, res) => {
  try {
    const member = await findMemberByClerkId(req.clerkUserId);
    if (!member)
      return res
        .status(404)
        .json({ success: false, message: "Profile not found" });
    return res.status(200).json({ success: true, member });
  } catch (error) {
    console.error("getMemberProfile error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ── getMemberSeat ─────────────────────────────────────────────────────────────

export const getMemberSeat = async (req, res) => {
  try {
    const member = await findMemberByClerkId(req.clerkUserId);
    if (!member)
      return res
        .status(404)
        .json({ success: false, message: "Member not found" });

    const seat = await MemberSeat.findOne({ membershipNo: member.membershipNo })
      .select("joinDate membershipNo")
      .lean();

    return res
      .status(200)
      .json({ success: true, joinDate: seat?.joinDate ?? null });
  } catch (error) {
    console.error("getMemberSeat error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ── requestAdmin ──────────────────────────────────────────────────────────────

export const requestAdmin = async (req, res) => {
  try {
    const member = await requestAdminAccess(req.clerkUserId);
    return res
      .status(200)
      .json({ success: true, message: "Admin request submitted", member });
  } catch (error) {
    const isBusinessError = [
      "Profile not found",
      "already an admin",
      "already pending",
    ].some((msg) => error.message?.includes(msg));

    if (isBusinessError) {
      return res.status(400).json({ success: false, message: error.message });
    }

    // FIX: never send internal / database error text to the client.
    console.error("requestAdmin error:", error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
