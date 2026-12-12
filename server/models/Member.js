import mongoose from "mongoose";

const memberSchema = new mongoose.Schema(
  {
    // ─────────────────────────────────────────────────────────────
    // Clerk identity
    // ─────────────────────────────────────────────────────────────
    clerkUserId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    profileImageUrl: {
      type: String,
      default: null,
      trim: true,
    },

    // Clerk's user.updated_at (ms) of the last webhook applied. Webhooks can
    // arrive out of order; an older event must not overwrite newer data.
    clerkUpdatedAt: {
      type: Number,
      default: null,
    },

    // ─────────────────────────────────────────────────────────────
    // Personal information
    // ─────────────────────────────────────────────────────────────
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },

    /*
     * Current member phone.
     *
     * IMPORTANT:
     * This is NOT the original registration credential.
     * The original registered phone lives in MemberSeat.registeredPhone.
     */
    phone: {
      type: String,
      required: true,
      trim: true,
    },

    designation: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50,
    },

    // ─────────────────────────────────────────────────────────────
    // Address information
    // ─────────────────────────────────────────────────────────────
    permanentAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    presentAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    // ─────────────────────────────────────────────────────────────
    // Membership
    // ─────────────────────────────────────────────────────────────
    membershipNo: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    // ─────────────────────────────────────────────────────────────
    // Multiple plots
    // ─────────────────────────────────────────────────────────────
    plots: {
      type: [
        {
          _id: false,

          plotNo: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
            maxlength: 10,
          },

          plotSize: {
            type: Number,
            required: true,
            enum: [13, 10, 9, 7, 6.5],
          },
        },
      ],

      required: true,

      validate: {
        validator: (plots) => Array.isArray(plots) && plots.length > 0,

        message: "At least one plot is required",
      },
    },

    // ─────────────────────────────────────────────────────────────
    // Nominee
    // ─────────────────────────────────────────────────────────────
    nominee: {
      type: {
        name: {
          type: String,
          required: true,
          trim: true,
          maxlength: 50,
        },

        phone: {
          type: String,
          required: true,
          trim: true,
        },

        // Optional: many nominees have no email address.
        email: {
          type: String,
          trim: true,
          lowercase: true,
        },
      },

      required: true,
    },

    // ─────────────────────────────────────────────────────────────
    // Authorization / role
    // ─────────────────────────────────────────────────────────────
    role: {
      type: String,
      enum: ["member", "admin"],
      default: "member",
    },

    pendingAdmin: {
      type: Boolean,
      default: false,
    },

    // ─────────────────────────────────────────────────────────────
    // Soft deletion
    // ─────────────────────────────────────────────────────────────
    status: {
      type: String,
      enum: ["active", "removed"],
      default: "active",
    },

    removedAt: {
      type: Date,
      default: null,
    },

    removedBy: {
      type: String,
      default: null,
    },

    // ─────────────────────────────────────────────────────────────
    // Payment concurrency marker
    // KEEP this.
    // ─────────────────────────────────────────────────────────────
    creditVersion: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  },
);

memberSchema.index({ role: 1 });
memberSchema.index({ status: 1 });

export default mongoose.model("Member", memberSchema);
