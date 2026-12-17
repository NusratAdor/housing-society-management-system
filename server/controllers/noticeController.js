// server/controllers/noticeController.js
//
// CHANGE (latest): uploadAttachment now captures file.originalname and
// returns it as attachmentOriginalName, which createNotice/updateNotice
// save onto the Notice document. This is what NoticeDetail.jsx now
// displays, instead of deriving a name from attachmentPublicId (which
// was either a random Cloudinary id or a timestamp-prefixed Supabase
// path — never meant to be shown to a member).
//
// PRIOR CHANGE: attachments split by file type across two storage
// providers, based on the mimetype of the uploaded file:
//   - Images (jpg/png/webp)  -> Cloudinary (unchanged from before —
//     this is what Cloudinary is actually built for: transformation,
//     optimization, CDN delivery for images)
//   - PDFs                   -> Supabase Storage (Cloudinary enforces
//     an account-level restriction on public PDF delivery that caused
//     the 401 errors; Supabase Storage has no such restriction)
//
// Both cases still populate the SAME `attachment` field on the Notice
// document — the frontend doesn't need to know or care which provider
// actually served a given file. attachmentType ("image" | "pdf") is
// what drives frontend rendering, exactly as before.
//
// attachmentPublicId now stores different things depending on provider:
//   - Cloudinary (images): the Cloudinary public_id, as before
//   - Supabase (PDFs): the storage path within the bucket, needed to
//     delete the file later
// This remains an internal implementation detail used only for
// deletion — it is never read for display anymore (that's now
// attachmentOriginalName's job).

// CHANGE (upload audit, 2026-12-04):
//   - Notice IMAGES now go through cloudinaryService.uploadImage, like every
//     other image (auto-rotate, max 1600px, compressed). Before, they were
//     uploaded raw: a 9 MB phone photo was stored and served as 9 MB.
//   - Update: the new attachment is uploaded and the notice saved FIRST; the
//     old file is deleted LAST. Before, the old file was deleted first, so a
//     failed upload left the notice pointing at a deleted file.
//   - title/summary must be strings and date a real date (400, not 500).
//   - PDFs: the real bytes are checked in middleware/verifyUpload.js; the
//     original (UTF-8, e.g. Bangla) filename is now read correctly by multer.
import { supabase } from "../configs/connectSupabase.js";
import { uploadImage, deleteImage } from "../services/cloudinaryService.js";
import { createNotificationOnce } from "../services/paymentNotificationService.js";
import Notice from "../models/Notice.js";

const SUPABASE_BUCKET = "notice-attachments";

// ─── Cloudinary helpers (images only now) ──────────────────────────────────

const uploadImageToCloudinary = async (file) => {
  const result = await uploadImage(file, "housing-system/notices");
  return { url: result.secure_url, publicId: result.public_id };
};

// deleteImage() logs and never throws.
const deleteImageFromCloudinary = (publicId) => deleteImage(publicId);

// ─── Supabase helpers (PDFs only) ───────────────────────────────────────────

const uploadPdfToSupabase = async (buffer, originalName) => {
  // A unique, safe filename — timestamp + sanitized original name avoids
  // collisions and keeps the original filename recognizable for admins
  // in the Supabase dashboard. This prefixed path is NEVER used for
  // display in the UI — see attachmentOriginalName below for that.
  const safeName = originalName.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  const path     = `notices/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from(SUPABASE_BUCKET)
    .upload(path, buffer, {
      contentType: "application/pdf",
      upsert:      false,
    });

  if (error) throw error;

  const { data } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(path);

  return { url: data.publicUrl, path };
};

const deletePdfFromSupabase = async (path) => {
  if (!path) return;
  try {
    const { error } = await supabase.storage.from(SUPABASE_BUCKET).remove([path]);
    if (error) console.error("[Notice] Supabase delete failed:", error.message);
  } catch (err) {
    console.error("[Notice] Supabase delete failed:", err.message);
  }
};

// ─── unified helpers — pick the right provider based on file type ─────────

const uploadAttachment = async (file) => {
  const isPdf = file.mimetype === "application/pdf";

  if (isPdf) {
    const { url, path } = await uploadPdfToSupabase(file.buffer, file.originalname);
    return {
      url,
      publicId:       path,
      originalName:   file.originalname, // clean name, captured before any prefixing
      attachmentType: "pdf",
    };
  }

  const { url, publicId } = await uploadImageToCloudinary(file);
  return {
    url,
    publicId,
    originalName:   file.originalname, // Cloudinary never had this — capture it ourselves
    attachmentType: "image",
  };
};

// Deletes an existing attachment from whichever provider it lives on.
// attachmentType tells us which — "pdf" means Supabase, anything else
// (including legacy notices with no attachmentType but an old image)
// means Cloudinary.
const deleteAttachment = async (publicId, attachmentType) => {
  if (!publicId) return;
  if (attachmentType === "pdf") {
    await deletePdfFromSupabase(publicId);
  } else {
    await deleteImageFromCloudinary(publicId);
  }
};

// ─── input helpers ────────────────────────────────────────────────────────────
const asText = (value) => (typeof value === "string" ? value.trim() : "");

// Returns a Date, or null when the value is not a real date.
const parseNoticeDate = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// ─── getNotices ───────────────────────────────────────────────────────────────

// Archive = NOT a deletion and NOT a separate collection. Every notice stays
// in the same collection forever; the list is only split by date when shown:
//   scope=recent  → dated within the last RECENT_NOTICE_DAYS days
//   scope=archive → older ones, one year at a time, ARCHIVE_PAGE_SIZE a page
//   scope=search  → title/summary text and/or date range over ALL notices
//   (no scope)    → every notice (admin list); `limit` for short previews
const RECENT_NOTICE_DAYS = 90;
const ARCHIVE_PAGE_SIZE = 20;
// Public endpoint: never send storage keys or the staff member's Clerk ID.
const NOTICE_LIST_FIELDS = "-content -imagePublicId -attachmentPublicId -createdBy";

const recentCutoff = () => new Date(Date.now() - RECENT_NOTICE_DAYS * 24 * 60 * 60 * 1000);

const toPage = (value) => {
  const page = Number.parseInt(value, 10);
  return Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1;
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const parseDay = (value, endOfDay = false) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

const paged = async (filter, page) => {
  const total = await Notice.countDocuments(filter);
  const totalPages = Math.max(1, Math.ceil(total / ARCHIVE_PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const notices = await Notice.find(filter)
    .sort({ date: -1, _id: -1 })
    .skip((safePage - 1) * ARCHIVE_PAGE_SIZE)
    .limit(ARCHIVE_PAGE_SIZE)
    .select(NOTICE_LIST_FIELDS)
    .lean();
  return { notices, page: safePage, totalPages, total, pageSize: ARCHIVE_PAGE_SIZE };
};

export const getNotices = async (req, res) => {
  try {
    const scope = typeof req.query.scope === "string" ? req.query.scope : "";

    if (scope === "recent") {
      const notices = await Notice.find({ date: { $gte: recentCutoff() } })
        .sort({ date: -1, _id: -1 })
        .select(NOTICE_LIST_FIELDS)
        .lean();
      return res.status(200).json({ success: true, notices, recentDays: RECENT_NOTICE_DAYS });
    }

    if (scope === "archive") {
      const cutoff = recentCutoff();
      const years = await Notice.aggregate([
        { $match: { date: { $lt: cutoff } } },
        { $group: { _id: { $year: "$date" }, count: { $sum: 1 } } },
        { $sort: { _id: -1 } },
      ]);
      const yearList = years.map((y) => ({ year: y._id, count: y.count }));
      if (yearList.length === 0) {
        return res.status(200).json({
          success: true, years: [], year: null, notices: [], page: 1, totalPages: 1, total: 0,
          pageSize: ARCHIVE_PAGE_SIZE,
        });
      }

      const requested = Number.parseInt(req.query.year, 10);
      const year = yearList.some((y) => y.year === requested) ? requested : yearList[0].year;
      const filter = {
        date: {
          $gte: new Date(Date.UTC(year, 0, 1)),
          $lt: new Date(Math.min(Date.UTC(year + 1, 0, 1), cutoff.getTime())),
        },
      };
      const result = await paged(filter, toPage(req.query.page));
      return res.status(200).json({ success: true, years: yearList, year, ...result });
    }

    if (scope === "search") {
      const text = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
      const from = parseDay(req.query.from);
      const to = parseDay(req.query.to, true);
      const filter = {};
      if (text) {
        const pattern = new RegExp(escapeRegex(text), "i");
        filter.$or = [{ title: pattern }, { summary: pattern }];
      }
      if (from || to) {
        filter.date = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
      }
      const result = await paged(filter, toPage(req.query.page));
      return res.status(200).json({ success: true, ...result });
    }

    // Default (admin list, previews). `limit` keeps the home page and the
    // dashboard from downloading every notice ever posted.
    const limit = Number.parseInt(req.query.limit, 10);
    const query = Notice.find().sort({ date: -1, _id: -1 }).select(NOTICE_LIST_FIELDS);
    if (Number.isSafeInteger(limit) && limit >= 1 && limit <= 50) query.limit(limit);
    const notices = await query.lean();

    return res.status(200).json({ success: true, notices });
  } catch (error) {
    console.error("getNotices error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── getNoticeById ────────────────────────────────────────────────────────────

export const getNoticeById = async (req, res) => {
  try {
    // Public endpoint: storage keys and the staff Clerk ID stay server-side.
    const notice = await Notice.findById(req.params.id)
      .select("-imagePublicId -attachmentPublicId -createdBy")
      .lean();
    if (!notice) {
      return res.status(404).json({ success: false, message: "Notice not found" });
    }
    return res.status(200).json({ success: true, notice });
  } catch (error) {
    console.error("getNoticeById error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── createNotice ─────────────────────────────────────────────────────────────

export const createNotice = async (req, res) => {
  try {
    const title = asText(req.body.title);
    const summary = asText(req.body.summary);
    const date = parseNoticeDate(req.body.date);

    if (!title) {
      return res.status(400).json({ success: false, message: "Title is required" });
    }
    if (!date) {
      return res.status(400).json({ success: false, message: "A valid date is required" });
    }
    if (!summary) {
      return res.status(400).json({ success: false, message: "Summary is required" });
    }

    let attachment             = "";
    let attachmentPublicId     = "";
    let attachmentOriginalName = "";
    let attachmentType         = "";

    if (req.file) {
      const result           = await uploadAttachment(req.file);
      attachment             = result.url;
      attachmentPublicId     = result.publicId;
      attachmentOriginalName = result.originalName;
      attachmentType         = result.attachmentType;
    }

    const notice = await Notice.create({
      title,
      date,
      summary,
      content: "",
      attachment,
      attachmentPublicId,
      attachmentOriginalName,
      attachmentType,
      createdBy: req.clerkUserId,
    });

    // In-app only (no email): one broadcast to all members per notice.
    // Best-effort: createNotificationOnce never throws; the eventKey stops a
    // duplicate if this request is ever retried.
    await createNotificationOnce({
      type: "Notice",
      eventKey: `NOTICE_PUBLISHED:${notice._id}`,
      content: `New notice: ${title.length > 120 ? `${title.slice(0, 117)}...` : title}`,
    });

    return res.status(201).json({ success: true, notice });
  } catch (error) {
    console.error("createNotice error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── updateNotice ─────────────────────────────────────────────────────────────

export const updateNotice = async (req, res) => {
  try {
    const notice = await Notice.findById(req.params.id);
    if (!notice) {
      return res.status(404).json({ success: false, message: "Notice not found" });
    }

    const { removeAttachment } = req.body;
    const title = asText(req.body.title);
    const summary = asText(req.body.summary);

    if (req.body.date !== undefined && req.body.date !== "") {
      const date = parseNoticeDate(req.body.date);
      if (!date) {
        return res.status(400).json({ success: false, message: "A valid date is required" });
      }
      notice.date = date;
    }
    if (title)   notice.title   = title;
    if (summary) notice.summary = summary;

    // The old file is deleted only AFTER the notice is saved (never before).
    const existingPublicId = notice.attachmentPublicId || notice.imagePublicId;
    const existingType     = notice.attachmentType || (notice.imagePublicId ? "image" : "");
    let oldToDelete = null;
    let newUpload   = null;

    if (req.file) {
      const result = await uploadAttachment(req.file);
      newUpload   = result;
      oldToDelete = existingPublicId;
      notice.attachment             = result.url;
      notice.attachmentPublicId     = result.publicId;
      notice.attachmentOriginalName = result.originalName;
      notice.attachmentType         = result.attachmentType;

      notice.image         = "";
      notice.imagePublicId = "";

    } else if (removeAttachment === "true") {
      oldToDelete = existingPublicId;

      notice.attachment             = "";
      notice.attachmentPublicId     = "";
      notice.attachmentOriginalName = "";
      notice.attachmentType         = "";
      notice.image                  = "";
      notice.imagePublicId          = "";
    }

    try {
      await notice.save();
    } catch (saveError) {
      // Notice unchanged: remove the file we just uploaded.
      if (newUpload) await deleteAttachment(newUpload.publicId, newUpload.attachmentType);
      throw saveError;
    }
    if (oldToDelete) await deleteAttachment(oldToDelete, existingType);

    return res.status(200).json({ success: true, notice });
  } catch (error) {
    console.error("updateNotice error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// ─── deleteNotice ─────────────────────────────────────────────────────────────

export const deleteNotice = async (req, res) => {
  try {
    const notice = await Notice.findById(req.params.id);
    if (!notice) {
      return res.status(404).json({ success: false, message: "Notice not found" });
    }

    const publicId = notice.attachmentPublicId || notice.imagePublicId;
    const type     = notice.attachmentType || (notice.imagePublicId ? "image" : "");
    await deleteAttachment(publicId, type);

    await Notice.findByIdAndDelete(req.params.id);
    return res.status(200).json({ success: true, message: "Notice deleted" });
  } catch (error) {
    console.error("deleteNotice error:", error.message);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};