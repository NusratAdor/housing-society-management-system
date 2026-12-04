// controllers/announcementController.js
//
// Mirrors committeeController.js's structure/conventions closely —
// same try/catch + {success, message} shape. The one addition is
// getActiveAnnouncement, which resolves "which single announcement
// should the homepage show right now" server-side: isActive, within
// its optional date window, highest priority first, most recent as
// the tie-breaker. The frontend never has to filter or compare dates —
// it just renders whatever this endpoint returns (or nothing).
//
// Audit fixes (2026-12-04):
//   - Dates: the form sends "YYYY-MM-DD". `new Date("2026-12-05")` is UTC
//     midnight = 06:00 in Dhaka, so an announcement ending on 5 Dec
//     disappeared at 06:00 that morning. Now startDate = start of that
//     Dhaka day, endDate = end of that Dhaka day. Invalid date → 400
//     (was a 500 CastError); end before start → 400.
//   - link: same rule as the website banner (in-site "/path", or
//     http(s)/mailto/tel). Anything else → 400 (defence in depth: the
//     banner already refuses to render other links).
//   - text/link must be strings, type must be info/warning/urgent → 400
//     instead of a crash or a ValidationError 500.

import Announcement, { ANNOUNCEMENT_TYPES } from "../models/Announcement.js";
import { parseDateString, getDhakaDayBounds } from "../utils/dateTime.js";

const TEXT_MAX = 500;
const LINK_MAX = 500;

const isAllowedLink = (link) =>
  (link.startsWith("/") && !link.startsWith("//")) || /^(https?:|mailto:|tel:)/i.test(link);

// "" / null → null; "YYYY-MM-DD" → that Dhaka day's start or end; else undefined (invalid).
const toDhakaDate = (value, edge) => {
  if (value === null || value === "") return null;
  const parts = parseDateString(value);
  if (!parts) return undefined;
  return getDhakaDayBounds(parts)[edge];
};

// Validates only the fields present in body. Returns { error } or { fields }.
const readFields = (body = {}) => {
  const fields = {};

  if (body.text !== undefined) {
    if (typeof body.text !== "string" || !body.text.trim()) return { error: "Announcement text is required" };
    if (body.text.trim().length > TEXT_MAX) return { error: `Announcement text must be under ${TEXT_MAX} characters` };
    fields.text = body.text.trim();
  }

  if (body.link !== undefined && body.link !== null) {
    if (typeof body.link !== "string") return { error: "Invalid link" };
    const link = body.link.trim();
    if (link.length > LINK_MAX) return { error: "Link is too long" };
    if (link && !isAllowedLink(link)) {
      return { error: "Link must start with / (a page on this site) or https://" };
    }
    fields.link = link;
  } else if (body.link === null) {
    fields.link = "";
  }

  if (body.type !== undefined) {
    if (!ANNOUNCEMENT_TYPES.includes(body.type)) return { error: "Invalid announcement type" };
    fields.type = body.type;
  }

  if (body.isActive !== undefined) fields.isActive = Boolean(body.isActive);
  if (body.priority !== undefined) fields.priority = Number(body.priority) || 0;

  if (body.startDate !== undefined) {
    const start = toDhakaDate(body.startDate, "start");
    if (start === undefined) return { error: "Invalid start date" };
    fields.startDate = start;
  }
  if (body.endDate !== undefined) {
    const end = toDhakaDate(body.endDate, "end");
    if (end === undefined) return { error: "Invalid end date" };
    fields.endDate = end;
  }

  return { fields };
};

const endBeforeStart = (startDate, endDate) =>
  startDate && endDate && endDate.getTime() < startDate.getTime();

// ─── GET (admin) — full list, newest first ─────────────────────────────────

export const getAnnouncements = async (req, res) => {
  try {
    const announcements = await Announcement.find().sort({ createdAt: -1 });
    return res.json({ success: true, announcements });
  } catch (error) {
    console.error("getAnnouncements error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── GET (public) — the single announcement the homepage should show ──────

export const getActiveAnnouncement = async (req, res) => {
  try {
    const now = new Date();

    const candidates = await Announcement.find({
      isActive: true,
      $and: [
        { $or: [{ startDate: null }, { startDate: { $lte: now } }] },
        { $or: [{ endDate: null }, { endDate: { $gte: now } }] },
      ],
    })
      .sort({ priority: -1, createdAt: -1 })
      .limit(1);

    return res.json({ success: true, announcement: candidates[0] || null });
  } catch (error) {
    console.error("getActiveAnnouncement error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── CREATE ──────────────────────────────────────────────────────────────

export const createAnnouncement = async (req, res) => {
  try {
    const body = req.body || {};
    if (body.text === undefined) {
      return res.status(400).json({ success: false, message: "Announcement text is required" });
    }

    const { error, fields } = readFields(body);
    if (error) return res.status(400).json({ success: false, message: error });

    const startDate = fields.startDate ?? null;
    const endDate = fields.endDate ?? null;
    if (endBeforeStart(startDate, endDate)) {
      return res.status(400).json({ success: false, message: "End date must be on or after the start date" });
    }

    const announcement = await Announcement.create({
      text: fields.text,
      link: fields.link ?? "",
      type: fields.type ?? "info",
      isActive: fields.isActive ?? true,
      startDate,
      endDate,
      priority: fields.priority ?? 0,
      createdBy: req.clerkUserId,
    });

    return res.status(201).json({ success: true, announcement });
  } catch (error) {
    console.error("createAnnouncement error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── UPDATE ──────────────────────────────────────────────────────────────

export const updateAnnouncement = async (req, res) => {
  try {
    const existing = await Announcement.findById(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, message: "Announcement not found" });
    }

    const { error, fields } = readFields(req.body);
    if (error) return res.status(400).json({ success: false, message: error });

    const startDate = fields.startDate !== undefined ? fields.startDate : existing.startDate;
    const endDate = fields.endDate !== undefined ? fields.endDate : existing.endDate;
    if (endBeforeStart(startDate, endDate)) {
      return res.status(400).json({ success: false, message: "End date must be on or after the start date" });
    }

    Object.assign(existing, fields);
    await existing.save();
    return res.json({ success: true, announcement: existing });
  } catch (error) {
    console.error("updateAnnouncement error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── DELETE ──────────────────────────────────────────────────────────────

export const deleteAnnouncement = async (req, res) => {
  try {
    const announcement = await Announcement.findById(req.params.id);
    if (!announcement) {
      return res.status(404).json({ success: false, message: "Announcement not found" });
    }

    await Announcement.findByIdAndDelete(req.params.id);
    return res.json({ success: true, message: "Announcement deleted" });
  } catch (error) {
    console.error("deleteAnnouncement error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};