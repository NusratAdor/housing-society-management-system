// server/controllers/faqController.js
//
// Member Q&A: a member asks (PendingQuestion) → admin answers (FAQ, private)
// → admin may promote it to the public home page (isPublic).
//
// Audit fixes (2026-12-04):
//   - answerFAQ: the pending question is CLAIMED atomically (findOneAndDelete)
//     before the FAQ is created. A double click, a retry or two admins
//     answering at once now creates ONE FAQ; the second request gets 409.
//     Asker name + clerkUserId come from the PendingQuestion in the DB, never
//     from the request body (the body could notify / attribute any member).
//     A withdrawn question can no longer be answered.
//   - All text inputs: must be strings, trimmed, length-limited → 400
//     (an array/object used to crash `.trim()` → 500).
//   - Notifications after a successful write never turn the response into
//     a 500 (that made the member/admin retry and create duplicates).
//   - getPublicFAQs: no longer returns `askedBy` (members' names were public
//     through the API; the home page never shows them).
//   - updateFAQ: an admin-deleted FAQ cannot be edited (it used to notify the
//     member about a deleted FAQ).
//   - deleteMemberPending: one conditional update (no race with answerFAQ).

import mongoose from "mongoose";
import FAQ             from "../models/FAQ.js";
import PendingQuestion from "../models/PendingQuestion.js";
import Notification    from "../models/Notification.js";

const QUESTION_MAX = 500;   // same as the member form (FAQSection MAX_CHARS)
const ANSWER_MAX   = 5000;
const NAME_MAX     = 100;

// Returns the trimmed string, or "" for a missing / non-string value.
const cleanText = (value) => (typeof value === "string" ? value.trim() : "");

const badRequest = (res, message) =>
  res.status(400).json({ success: false, message });

// Side effects after the main write: log, never fail the request.
const notifySafely = async (label, data) => {
  try {
    await Notification.create(data);
  } catch (error) {
    console.error(`${label} notification failed:`, error.message);
  }
};

// ─── PUBLIC ──────────────────────────────────────────────────────────────────

// Home page FAQ section — only explicitly promoted FAQs
export const getPublicFAQs = async (req, res) => {
  try {
    const faqs = await FAQ.find({
      isPublic:        true,
      deletedByAdmin:  false,
    })
      .sort({ answeredAt: -1 })
      .limit(10)
      .select("question answer answeredAt");

    return res.status(200).json({ success: true, faqs });
  } catch (error) {
    console.error("getPublicFAQs error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── MEMBER ───────────────────────────────────────────────────────────────────

// Member's own answered FAQs — excludes deleted by either party
export const getMemberFAQs = async (req, res) => {
  try {
    const faqs = await FAQ.find({
      clerkUserId:     req.clerkUserId,
      deletedByMember: false,
      deletedByAdmin:  false,
    }).sort({ answeredAt: -1 });

    return res.status(200).json({ success: true, faqs });
  } catch (error) {
    console.error("getMemberFAQs error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Member's own pending questions (persist across refresh)
export const getMemberPending = async (req, res) => {
  try {
    const pending = await PendingQuestion.find({
      clerkUserId:     req.clerkUserId,
      deletedByMember: false,
    }).sort({ createdAt: -1 });

    return res.status(200).json({ success: true, pending });
  } catch (error) {
    console.error("getMemberPending error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Submit a new pending question
export const submitPending = async (req, res) => {
  try {
    const question = cleanText(req.body?.question);
    if (!question) return badRequest(res, "Question is required");
    if (question.length > QUESTION_MAX) {
      return badRequest(res, `Question must be under ${QUESTION_MAX} characters`);
    }

    const askedBy = req.member?.name || "Member";
    const pending = await PendingQuestion.create({
      question,
      clerkUserId: req.clerkUserId,
      askedBy,
    });

    await notifySafely("submitPending", {
      type:      "Question",
      content:   `New question from ${askedBy}: "${question}"`,
      adminOnly: true,
    });

    return res.status(201).json({ success: true, pending });
  } catch (error) {
    console.error("submitPending error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Member withdraws their own pending question before admin answers
export const deleteMemberPending = async (req, res) => {
  try {
    const pending = await PendingQuestion.findOneAndUpdate(
      { _id: req.params.id, clerkUserId: req.clerkUserId, deletedByMember: false },
      { $set: { deletedByMember: true } },
      { new: true }
    );

    if (!pending) {
      return res
        .status(404)
        .json({ success: false, message: "Question not found or already answered" });
    }

    return res.json({ success: true, message: "Question withdrawn" });
  } catch (error) {
    console.error("deleteMemberPending error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Member hides an answered FAQ from their view (admin view unaffected)
export const deleteMemberFAQ = async (req, res) => {
  try {
    const faq = await FAQ.findOne({
      _id:         req.params.id,
      clerkUserId: req.clerkUserId,
    });

    if (!faq) {
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found or not yours" });
    }

    faq.deletedByMember = true;
    await faq.save();

    return res.json({ success: true, message: "Removed from your view" });
  } catch (error) {
    console.error("deleteMemberFAQ error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── ADMIN ────────────────────────────────────────────────────────────────────

// Admin sees all non-deleted FAQs regardless of member soft-delete
export const getFAQs = async (req, res) => {
  try {
    const faqs = await FAQ.find({
      deletedByAdmin: false,
    }).sort({ answeredAt: -1 });

    return res.status(200).json({ success: true, faqs });
  } catch (error) {
    console.error("getFAQs error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Admin sees pending questions not withdrawn by the member (?all=true: all)
export const getPending = async (req, res) => {
  try {
    const filter = req.query.all === "true"
      ? {}
      : { deletedByMember: false };

    const pending = await PendingQuestion
      .find(filter)
      .sort({ createdAt: -1 });

    return res.status(200).json({ success: true, pending });
  } catch (error) {
    console.error("getPending error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Answer a member's pending question (pendingId) or write a new FAQ from scratch.
export const answerFAQ = async (req, res) => {
  try {
    const answer    = cleanText(req.body?.answer);
    const pendingId = req.body?.pendingId || null;

    if (!answer) return badRequest(res, "Answer is required");
    if (answer.length > ANSWER_MAX) {
      return badRequest(res, `Answer must be under ${ANSWER_MAX} characters`);
    }
    if (pendingId && !mongoose.isValidObjectId(pendingId)) {
      return badRequest(res, "Invalid pending question id");
    }

    let question, askedBy, clerkUserId;
    let claimed = null;

    if (pendingId) {
      // Atomic claim: only ONE request can take this pending question.
      claimed = await PendingQuestion.findOneAndDelete({
        _id: pendingId,
        deletedByMember: false,
      });
      if (!claimed) {
        return res.status(409).json({
          success: false,
          message: "This question was already answered or withdrawn. Refresh the list.",
        });
      }
      // Identity comes from the DB record, not from the request body.
      question    = claimed.question;
      askedBy     = claimed.askedBy || "Member";
      clerkUserId = claimed.clerkUserId || null;
    } else {
      // FAQ written from scratch by the admin: no member behind it.
      question    = cleanText(req.body?.question);
      askedBy     = cleanText(req.body?.askedBy).slice(0, NAME_MAX) || "Member";
      clerkUserId = null;
      if (!question) return badRequest(res, "Question is required");
      if (question.length > QUESTION_MAX) {
        return badRequest(res, `Question must be under ${QUESTION_MAX} characters`);
      }
    }

    let faq;
    try {
      faq = await FAQ.create({
        question,
        answer,
        askedBy,
        clerkUserId,
        answeredAt: new Date(),
        // isPublic defaults false — admin must explicitly promote it
      });
    } catch (error) {
      // Put the member's question back so it is not lost; then report the error.
      if (claimed) {
        await PendingQuestion.create(claimed.toObject()).catch((restoreError) =>
          console.error("answerFAQ restore pending failed:", restoreError.message)
        );
      }
      throw error;
    }

    if (clerkUserId) {
      await notifySafely("answerFAQ(member)", {
        type:        "FAQ",
        content:     `Your question has been answered: "${question}"`,
        clerkUserId,
        adminOnly:   false,
      });
    }
    await notifySafely("answerFAQ(admin)", {
      type:      "FAQ",
      content:   `FAQ answered: "${question}"`,
      adminOnly: true,
    });

    return res.status(201).json({ success: true, faq });
  } catch (error) {
    console.error("answerFAQ error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Admin updates answer text
export const updateFAQ = async (req, res) => {
  try {
    const answer = cleanText(req.body?.answer);
    if (!answer) return badRequest(res, "Answer is required");
    if (answer.length > ANSWER_MAX) {
      return badRequest(res, `Answer must be under ${ANSWER_MAX} characters`);
    }

    const faq = await FAQ.findOneAndUpdate(
      { _id: req.params.id, deletedByAdmin: false },
      { answer, answeredAt: new Date() },
      { new: true }
    );

    if (!faq) {
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found" });
    }

    if (faq.clerkUserId) {
      await notifySafely("updateFAQ", {
        type:        "FAQ",
        content:     `Your FAQ was updated: "${faq.question}"`,
        clerkUserId: faq.clerkUserId,
        adminOnly:   false,
      });
    }

    return res.json({ success: true, faq });
  } catch (error) {
    console.error("updateFAQ error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Admin soft-deletes FAQ — member view filters deletedByAdmin:true
// No notification to member (intentional — admin housekeeping action)
export const deleteFAQ = async (req, res) => {
  try {
    const faq = await FAQ.findById(req.params.id);

    if (!faq) {
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found" });
    }

    faq.deletedByAdmin = true;
    // Also retract public visibility when admin deletes
    faq.isPublic = false;
    await faq.save();

    return res.json({ success: true, message: "FAQ removed" });
  } catch (error) {
    console.error("deleteFAQ error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Admin hard-deletes a pending question (discarding it entirely)
export const deletePending = async (req, res) => {
  try {
    const question = await PendingQuestion.findById(req.params.id);

    if (!question) {
      return res
        .status(404)
        .json({ success: false, message: "Question not found" });
    }

    await PendingQuestion.findByIdAndDelete(req.params.id);

    return res.json({ success: true, message: "Pending question removed" });
  } catch (error) {
    console.error("deletePending error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// Admin toggles isPublic — the gate between private Q&A and public home FAQ
export const togglePublic = async (req, res) => {
  try {
    const faq = await FAQ.findById(req.params.id);

    if (!faq) {
      return res
        .status(404)
        .json({ success: false, message: "FAQ not found" });
    }

    if (faq.deletedByAdmin) {
      return res
        .status(400)
        .json({ success: false, message: "Cannot promote a deleted FAQ" });
    }

    faq.isPublic = !faq.isPublic;
    await faq.save();

    return res.json({
      success:  true,
      faq,
      message: faq.isPublic
        ? "FAQ is now public on home page"
        : "FAQ removed from home page",
    });
  } catch (error) {
    console.error("togglePublic error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};