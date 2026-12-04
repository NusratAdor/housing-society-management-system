// server/models/CommitteeDocument.js
//
// Rules & regulations PDFs, grouped by committee/section (not by person):
// society bye-laws, membership rules, Executive Committee rules, Advisory
// Committee rules. Public information, so the file is in the public
// Supabase bucket and has a public URL.
//
// `category` keys are stored data and never change; the website shows a
// translated label for each.

import mongoose from "mongoose";

export const RULE_CATEGORIES = [
  "general",            // Society constitution / bye-laws
  "membership",         // Rules for members
  "executiveCommittee", // Executive Committee
  "adviser",            // Advisory Committee
];

const committeeDocumentSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: RULE_CATEGORIES,
      required: true,
    },
    title:        { type: String, required: true, trim: true, maxlength: 150 },
    description:  { type: String, trim: true, default: "", maxlength: 500 },
    fileUrl:      { type: String, required: true },
    filePath:     { type: String, required: true },
    originalName: { type: String, required: true, trim: true, maxlength: 255 },
    fileSize:     { type: Number, required: true },
    order:        { type: Number, default: 0 },
    createdBy:    { type: String, required: true },
    updatedBy:    { type: String, default: "" },
  },
  { timestamps: true }
);

committeeDocumentSchema.index({ category: 1, order: 1, createdAt: -1 });

export default mongoose.model("CommitteeDocument", committeeDocumentSchema);
