import mongoose, { Schema, Document, Model } from "mongoose";

export type UsageOutcome = "success" | "rate_limited" | "invalid_key" | "model_error" | "provider_error" | "network_error" | "invalid_output" | "forbidden";

export interface IGroqUsageEvent extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  credentialId: mongoose.Types.ObjectId;
  quotaGroupId: mongoose.Types.ObjectId;
  aiModel: string;
  /** What triggered the call, e.g. `writing:improve` or `connection_test`. */
  purpose: string;
  /** Token counts exactly as reported by Groq's `usage` object (0 when the call failed). */
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  statusCode: number;
  outcome: UsageOutcome;
  errorCode?: string;
  endpoint: string;
  /** 0 for the first attempt of a generation, 1+ for failovers/retries. Never contains prompt content. */
  attempt: number;
  timestamp: Date;
  createdAt: Date;
}

const GroqUsageEventSchema = new Schema<IGroqUsageEvent>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    credentialId: { type: Schema.Types.ObjectId, ref: "GroqCredential", required: true },
    quotaGroupId: { type: Schema.Types.ObjectId, ref: "QuotaGroup", required: true },
    aiModel: { type: String, required: true },
    purpose: { type: String, default: "generation" },
    promptTokens: { type: Number, default: 0 },
    completionTokens: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    durationMs: { type: Number, default: 0 },
    statusCode: { type: Number, default: 200 },
    outcome: {
      type: String,
      enum: ["success", "rate_limited", "invalid_key", "model_error", "provider_error", "network_error", "invalid_output", "forbidden"],
      default: "success",
    },
    errorCode: { type: String },
    endpoint: { type: String, required: true },
    attempt: { type: Number, default: 0 },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

GroqUsageEventSchema.index({ userId: 1, timestamp: -1 });
GroqUsageEventSchema.index({ quotaGroupId: 1, timestamp: -1 });
// Usage history is kept for 90 days.
GroqUsageEventSchema.index({ timestamp: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

export const GroqUsageEvent: Model<IGroqUsageEvent> =
  mongoose.models.GroqUsageEvent || mongoose.model<IGroqUsageEvent>("GroqUsageEvent", GroqUsageEventSchema);
