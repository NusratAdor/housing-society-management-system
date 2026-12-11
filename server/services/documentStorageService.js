// server/services/documentStorageService.js
//
// Supabase Storage helpers for PDF documents.
//   - PRIVATE bucket "member-documents": member deeds etc. No public URL;
//     read back only through the backend (downloadPdf) after an auth check.
//   - PUBLIC bucket "notice-attachments", folder "committee-rules/":
//     rules & regulations PDFs anyone may read.

import crypto from "node:crypto";
import { supabase } from "../configs/connectSupabase.js";

export const PRIVATE_BUCKET = "member-documents";
export const PUBLIC_BUCKET = "notice-attachments";
// PRIVATE bucket for manual-payment proofs (screenshots / deposit slips).
// Create it in Supabase as Private, 5 MB limit, MIME image/jpeg, image/png,
// image/webp, application/pdf. Files are only streamed through the backend.
export const PROOF_BUCKET = "payment-proofs";

// Storage key: random + sanitized name. The original (possibly Bangla) name
// is kept in MongoDB for display; the key never needs to be readable.
const buildPath = (folder, originalName) => {
  const safe = String(originalName || "document.pdf")
    .replace(/[^a-zA-Z0-9.\-_]/g, "_")
    .slice(-80);
  return `${folder}/${Date.now()}-${crypto.randomBytes(6).toString("hex")}-${safe}`;
};

export const uploadPdf = async ({ bucket, folder, file }) => {
  const path = buildPath(folder, file.originalname);
  const { error } = await supabase.storage.from(bucket).upload(path, file.buffer, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (error) throw error;
  return path;
};

// Generic private upload (proofs): keeps the verified MIME type.
export const uploadPrivateFile = async ({ bucket, folder, file }) => {
  const path = buildPath(folder, file.originalname);
  const { error } = await supabase.storage.from(bucket).upload(path, file.buffer, {
    contentType: file.mimetype,
    upsert: false,
  });
  if (error) throw error;
  return path;
};

export const downloadFile = async ({ bucket, path }) => {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
};

export const publicUrlFor = (path) =>
  supabase.storage.from(PUBLIC_BUCKET).getPublicUrl(path).data.publicUrl;

export const downloadPdf = async ({ bucket, path }) => {
  const { data, error } = await supabase.storage.from(bucket).download(path);
  if (error) throw error;
  return Buffer.from(await data.arrayBuffer());
};

// Best-effort: logs and never throws (an orphan file is harmless; a failed
// request after the DB already changed is not).
// Supabase pauses a Free-plan project after a week without database
// activity. This project uses Supabase only for files, so a quiet week (no
// upload, no private download) could pause it and every PDF link would stop
// working. Listing one object is a real Storage API call (it reads the
// storage tables in Supabase's database). Runs once a day from the jobs.
export const keepStorageActive = async () => {
  const { error } = await supabase.storage.from(PRIVATE_BUCKET).list("", { limit: 1 });
  if (error) throw error;
};

export const removeFile = async ({ bucket, path }) => {
  if (!path) return;
  try {
    const { error } = await supabase.storage.from(bucket).remove([path]);
    if (error) console.error(`[Storage] delete failed (${bucket}):`, error.message);
  } catch (error) {
    console.error(`[Storage] delete failed (${bucket}):`, error.message);
  }
};

// RFC 6266: ASCII fallback + UTF-8 name, so Bangla filenames survive.
export const sendPdf = (res, buffer, originalName) => {
  const name = String(originalName || "document.pdf");
  const ascii = name.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
  res.set({
    "Content-Type": "application/pdf",
    "Content-Length": buffer.length,
    "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "no-store",
  });
  return res.send(buffer);
};
