import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * - `select`: pick from `options` (new options can be added while typing an entry)
 * - `text`: short single-line value
 * - `longtext`: description in the user's own words; can be summarized by AI
 */
export type ProgressColumnKind = "select" | "text" | "longtext";

export interface IProgressColumn {
  key: string;
  label: string;
  kind: ProgressColumnKind;
  options: string[];
  aiSummarize: boolean;
}

export interface IProgressReport extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  title: string;
  cadence: "daily" | "weekly" | "monthly";
  /** The Date column is implicit and always first; these are the configurable columns after it. */
  columns: IProgressColumn[];
  archived: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ColumnSchema = new Schema<IProgressColumn>(
  {
    key: { type: String, required: true, match: /^[a-z0-9_]{1,40}$/ },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    kind: { type: String, enum: ["select", "text", "longtext"], default: "text" },
    options: { type: [String], default: [] },
    aiSummarize: { type: Boolean, default: false },
  },
  { _id: false }
);

const ProgressReportSchema = new Schema<IProgressReport>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    cadence: { type: String, enum: ["daily", "weekly", "monthly"], default: "daily" },
    columns: { type: [ColumnSchema], default: [] },
    archived: { type: Boolean, default: false },
  },
  { timestamps: true }
);

ProgressReportSchema.index({ workspaceId: 1, projectId: 1, archived: 1, updatedAt: -1 });

export const ProgressReport: Model<IProgressReport> =
  mongoose.models.ProgressReport || mongoose.model<IProgressReport>("ProgressReport", ProgressReportSchema);
