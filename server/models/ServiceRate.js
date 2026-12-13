// server/models/ServiceRate.js
//
// Price shown to members for a service (today only the guest house, per
// night). One document per service. Display only: billing is done by the
// office, so this is NOT part of the accounting (no charge is created).

import mongoose from "mongoose";

export const SERVICE_RATE_LIMITS = { min: 0, max: 100000 };

const serviceRateSchema = new mongoose.Schema(
  {
    service: {
      type: String,
      enum: ["guest-house"],
      required: true,
      unique: true,
    },
    amount: {
      type: Number,
      required: true,
      min: SERVICE_RATE_LIMITS.min,
      max: SERVICE_RATE_LIMITS.max,
    },
    // Clerk user id of the admin who last changed it.
    updatedBy: String,
  },
  { timestamps: true },
);

export default mongoose.model("ServiceRate", serviceRateSchema);
