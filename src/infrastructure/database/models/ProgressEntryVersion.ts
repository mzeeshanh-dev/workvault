import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Snapshot of a progress entry's user-authored content before an edit, so editing never
 * silently loses what was recorded earlier.
 */
export interface IProgressEntryVersion extends Document {
  _id: mongoose.Types.ObjectId;
  entryId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  revision: number;
  originalInput: string;
  workDate: string;
  tags: string[];
  summary?: string;
  editedBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

const ProgressEntryVersionSchema = new Schema<IProgressEntryVersion>(
  {
    entryId: { type: Schema.Types.ObjectId, ref: "ProgressEntry", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    revision: { type: Number, required: true },
    originalInput: { type: String, required: true },
    workDate: { type: String, required: true },
    tags: { type: [String], default: [] },
    summary: String,
    editedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

ProgressEntryVersionSchema.index({ entryId: 1, revision: -1 }, { unique: true });
ProgressEntryVersionSchema.index({ workspaceId: 1 });

export const ProgressEntryVersion: Model<IProgressEntryVersion> =
  mongoose.models.ProgressEntryVersion ||
  mongoose.model<IProgressEntryVersion>("ProgressEntryVersion", ProgressEntryVersionSchema);
