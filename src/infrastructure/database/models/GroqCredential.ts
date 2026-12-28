import mongoose, { Schema, Document, Model } from "mongoose";

export type ConnectionStatus =
  | "UNTESTED"
  | "CONNECTED"
  | "INVALID_API_KEY"
  | "MODEL_UNAVAILABLE"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "CONFIGURATION_MISSING"
  | "PROVIDER_ERROR"
  | "FORBIDDEN";

export interface IGroqCredential extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  label: string;
  quotaGroupId: mongoose.Types.ObjectId;
  organizationName: string;
  /** AES-256-GCM ciphertext. Never selected by default and never returned to clients. */
  encryptedKey: {
    ciphertext: string;
    iv: string;
    tag: string;
    version: string;
  };
  maskedKey: string;
  /** SHA-256 of the key, used only to reject duplicates without decrypting. */
  keyFingerprint: string;
  preferredModel: string;
  availableModels: string[];
  modelsFetchedAt?: Date;
  /** User-controlled on/off switch. */
  isActive: boolean;
  /** False once Groq rejected the key (401/403). Cleared by a successful connection test. */
  isValid: boolean;
  connectionStatus: ConnectionStatus;
  connectionMessage?: string;
  lastTestedAt?: Date;
  lastUsedAt?: Date;
  lastErrorAt?: Date;
  /** Key-level cooldown after 429 / 403 / repeated 5xx; the key is skipped by rotation until then. */
  cooldownUntil?: Date;
  cooldownReason?: string;
  /** Consecutive transient failures (5xx / network); reset by a successful call. */
  consecutiveFailures: number;
  createdAt: Date;
  updatedAt: Date;
}

const GroqCredentialSchema = new Schema<IGroqCredential>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    quotaGroupId: { type: Schema.Types.ObjectId, ref: "QuotaGroup", required: true, index: true },
    organizationName: { type: String, default: "Default Organization", trim: true, maxlength: 80 },
    encryptedKey: {
      type: {
        ciphertext: { type: String, required: true },
        iv: { type: String, required: true },
        tag: { type: String, required: true },
        version: { type: String, required: true },
      },
      required: true,
      select: false,
    },
    maskedKey: { type: String, required: true },
    keyFingerprint: { type: String, required: true, select: false },
    preferredModel: { type: String, required: true },
    availableModels: { type: [String], default: [] },
    modelsFetchedAt: { type: Date },
    isActive: { type: Boolean, default: true },
    isValid: { type: Boolean, default: true },
    connectionStatus: {
      type: String,
      enum: [
        "UNTESTED",
        "CONNECTED",
        "INVALID_API_KEY",
        "MODEL_UNAVAILABLE",
        "RATE_LIMITED",
        "NETWORK_ERROR",
        "CONFIGURATION_MISSING",
        "PROVIDER_ERROR",
        "FORBIDDEN",
      ],
      default: "UNTESTED",
    },
    connectionMessage: { type: String },
    lastTestedAt: { type: Date },
    lastUsedAt: { type: Date },
    lastErrorAt: { type: Date },
    cooldownUntil: { type: Date },
    cooldownReason: { type: String },
    consecutiveFailures: { type: Number, default: 0 },
  },
  { timestamps: true }
);

GroqCredentialSchema.index({ userId: 1, isActive: 1, isValid: 1 });
GroqCredentialSchema.index({ userId: 1, keyFingerprint: 1 }, { unique: true });

export const GroqCredential: Model<IGroqCredential> =
  mongoose.models.GroqCredential || mongoose.model<IGroqCredential>("GroqCredential", GroqCredentialSchema);
