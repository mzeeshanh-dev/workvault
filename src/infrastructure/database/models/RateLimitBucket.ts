import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Fixed-window rate-limit counter shared by every serverless instance. One document per
 * (key, window); MongoDB removes expired windows through the TTL index.
 */
export interface IRateLimitBucket extends Document {
  key: string;
  windowStart: Date;
  count: number;
  expiresAt: Date;
}

const RateLimitBucketSchema = new Schema<IRateLimitBucket>(
  {
    key: { type: String, required: true },
    windowStart: { type: Date, required: true },
    count: { type: Number, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false }
);

RateLimitBucketSchema.index({ key: 1, windowStart: 1 }, { unique: true });
RateLimitBucketSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitBucket: Model<IRateLimitBucket> =
  mongoose.models.RateLimitBucket || mongoose.model<IRateLimitBucket>("RateLimitBucket", RateLimitBucketSchema);
