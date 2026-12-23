import mongoose, { Schema, Document, Model } from "mongoose";

/** Number of retired refresh-token hashes remembered per session for replay detection. */
export const RETIRED_TOKEN_HISTORY = 50;

export interface ISession extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  tokenFamilyId: string; // One family per login; every rotation stays in the same family
  refreshTokenHash: string; // HMAC-SHA256 hash of the currently valid refresh token
  prevRefreshTokenHash?: string; // Token rotated most recently (accepted only inside the grace window)
  retiredTokenHashes: string[]; // Older rotated tokens; presenting one of these is treated as theft
  replacementEncrypted?: string; // Encrypted result of the last rotation, replayed to concurrent requests
  graceExpiresAt?: Date; // End of the concurrency grace window (15 s)
  rotationCount: number;
  userAgent?: string;
  ipAddress?: string;
  isRevoked: boolean;
  revokedReason?: string;
  revokedAt?: Date;
  expiresAt: Date;
  lastUsedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SessionSchema = new Schema<ISession>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    tokenFamilyId: { type: String, required: true, index: true },
    refreshTokenHash: { type: String, required: true, unique: true },
    prevRefreshTokenHash: { type: String, index: true, sparse: true },
    retiredTokenHashes: { type: [String], default: [], index: true },
    replacementEncrypted: { type: String },
    graceExpiresAt: { type: Date },
    rotationCount: { type: Number, default: 0 },
    userAgent: { type: String },
    ipAddress: { type: String },
    isRevoked: { type: Boolean, default: false },
    revokedReason: { type: String },
    revokedAt: { type: Date },
    expiresAt: { type: Date, required: true },
    lastUsedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// Purge sessions automatically once their refresh token has expired.
SessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
SessionSchema.index({ userId: 1, isRevoked: 1, lastUsedAt: -1 });

export const Session: Model<ISession> = mongoose.models.Session || mongoose.model<ISession>("Session", SessionSchema);
