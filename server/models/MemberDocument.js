// server/models/MemberDocument.js
//
// Optional PDFs a member keeps on file (deed / দলিল, allotment letter, ...).
// Separate collection (not an array inside Member) so the Member document
// and its protected-field rules stay unchanged, and a list is only loaded
// when someone opens it.
//
// The file itself lives in a PRIVATE Supabase bucket. There is no public URL:
// the backend checks who is asking (the owner or an admin) and streams it.

import mongoose from "mongoose";

const memberDocumentSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Member",
      required: true,
    },
    title:        { type: String, required: true, trim: true, maxlength: 120 },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    storagePath:  { type: String, required: true },
    fileSize:     { type: Number, required: true },
    uploadedBy:   { type: String, required: true }, // clerkUserId
  },
  { timestamps: true }
);

// The only query shape: one member's documents, newest first.
memberDocumentSchema.index({ member: 1, createdAt: -1 });

export default mongoose.model("MemberDocument", memberDocumentSchema);
