import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Server warnings and errors, persisted for the Super Admin log view. The logger redacts
 * secrets before anything reaches here. Kept for 30 days.
 */
export interface ISystemLog extends Document {
  _id: mongoose.Types.ObjectId;
  level: "warn" | "error";
  message: string;
  requestId?: string;
  userId?: string;
  path?: string;
  errorName?: string;
  errorMessage?: string;
  errorCode?: string;
  context?: Record<string, unknown>;
  createdAt: Date;
}

export const SYSTEM_LOG_RETENTION_DAYS = 30;

const SystemLogSchema = new Schema<ISystemLog>(
  {
    level: { type: String, enum: ["warn", "error"], required: true },
    message: { type: String, required: true, maxlength: 500 },
    requestId: String,
    userId: String,
    path: { type: String, maxlength: 300 },
    errorName: { type: String, maxlength: 100 },
    errorMessage: { type: String, maxlength: 1000 },
    errorCode: { type: String, maxlength: 100 },
    context: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

SystemLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: SYSTEM_LOG_RETENTION_DAYS * 86_400 });
SystemLogSchema.index({ level: 1, createdAt: -1 });

export const SystemLog: Model<ISystemLog> = mongoose.models.SystemLog || mongoose.model<ISystemLog>("SystemLog", SystemLogSchema);
