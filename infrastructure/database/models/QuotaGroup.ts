import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Persisted routing state of a quota group. INVALID / DISABLED are credential-level states
 * (see GroqCredential); a group itself is ACTIVE, NEAR_LIMIT or COOLDOWN.
 */
export type QuotaGroupStatus = "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN";

/**
 * Snapshot of the rate-limit headers from the most recent Groq response for this group.
 * Groq semantics: `*-requests` headers describe the requests-per-DAY limit (RPD),
 * `*-tokens` headers describe the tokens-per-MINUTE limit (TPM).
 */
export interface IProviderSnapshot {
  requestsPerDayLimit?: number;
  requestsPerDayRemaining?: number;
  requestsPerDayResetAt?: Date;
  tokensPerMinuteLimit?: number;
  tokensPerMinuteRemaining?: number;
  tokensPerMinuteResetAt?: Date;
  observedAt?: Date;
  model?: string;
}

/** Optional limits entered by the user (from the Groq console) for dimensions Groq does not report. */
export interface IConfiguredLimits {
  requestsPerMinute?: number;
  requestsPerDay?: number;
  tokensPerMinute?: number;
  tokensPerDay?: number;
}

export interface IQuotaGroup extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  /** Normalized organization label; keys with the same label share this group's quota. */
  organizationId: string;
  name: string;
  status: QuotaGroupStatus;
  statusReason?: string;
  /** When status is NEAR_LIMIT / COOLDOWN: the earliest time the group may be used again. */
  resumeAt?: Date;
  providerSnapshot: IProviderSnapshot;
  configuredLimits: IConfiguredLimits;
  lastSelectedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const QuotaGroupSchema = new Schema<IQuotaGroup>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    organizationId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    status: { type: String, enum: ["ACTIVE", "NEAR_LIMIT", "COOLDOWN"], default: "ACTIVE" },
    statusReason: { type: String },
    resumeAt: { type: Date },
    providerSnapshot: {
      requestsPerDayLimit: Number,
      requestsPerDayRemaining: Number,
      requestsPerDayResetAt: Date,
      tokensPerMinuteLimit: Number,
      tokensPerMinuteRemaining: Number,
      tokensPerMinuteResetAt: Date,
      observedAt: Date,
      model: String,
    },
    configuredLimits: {
      requestsPerMinute: { type: Number, min: 1 },
      requestsPerDay: { type: Number, min: 1 },
      tokensPerMinute: { type: Number, min: 1 },
      tokensPerDay: { type: Number, min: 1 },
    },
    lastSelectedAt: { type: Date },
  },
  { timestamps: true, minimize: false }
);

QuotaGroupSchema.index({ userId: 1, organizationId: 1 }, { unique: true });

export const QuotaGroup: Model<IQuotaGroup> =
  mongoose.models.QuotaGroup || mongoose.model<IQuotaGroup>("QuotaGroup", QuotaGroupSchema);
