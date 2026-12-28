import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Per-user round-robin position over that user's Groq keys. Incremented atomically with
 * `$inc`, so concurrent requests on different serverless instances each get a distinct turn.
 */
export interface IGroqRotationCursor extends Document {
  userId: mongoose.Types.ObjectId;
  counter: number;
  updatedAt: Date;
}

const GroqRotationCursorSchema = new Schema<IGroqRotationCursor>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    counter: { type: Number, default: 0 },
  },
  { timestamps: { createdAt: false, updatedAt: true }, versionKey: false }
);

export const GroqRotationCursor: Model<IGroqRotationCursor> =
  mongoose.models.GroqRotationCursor || mongoose.model<IGroqRotationCursor>("GroqRotationCursor", GroqRotationCursorSchema);
