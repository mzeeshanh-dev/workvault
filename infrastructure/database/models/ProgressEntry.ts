import mongoose, { Schema, Document, Model } from "mongoose";

export type ProgressStatus = "completed" | "in_progress" | "blocked" | "planned";

export interface IProgressEntry extends Document {
  _id: mongoose.Types.ObjectId;
  reportId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  /** Calendar date of the work, `YYYY-MM-DD` (no time zone shifting). */
  date: string;
  /** Final value per column key (what is shown and exported). */
  values: Record<string, string>;
  /** The user's original wording for columns that were rewritten by AI. */
  originalValues: Record<string, string>;
  /** Fields extracted by the AI progress summarizer, when used. */
  details?: {
    activity?: string;
    outcome?: string;
    status?: ProgressStatus;
    blockers: string[];
    nextSteps: string[];
  };
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  /** All column values joined (derived on save) — backs the assistant's text search. */
  searchText: string;
  createdAt: Date;
  updatedAt: Date;
}

const ProgressEntrySchema = new Schema<IProgressEntry>(
  {
    reportId: { type: Schema.Types.ObjectId, ref: "ProgressReport", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    values: { type: Schema.Types.Mixed, default: {} },
    originalValues: { type: Schema.Types.Mixed, default: {} },
    details: {
      activity: String,
      outcome: String,
      status: { type: String, enum: ["completed", "in_progress", "blocked", "planned"] },
      blockers: { type: [String], default: undefined },
      nextSteps: { type: [String], default: undefined },
    },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    searchText: { type: String, default: "" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, minimize: false }
);

ProgressEntrySchema.index({ workspaceId: 1, reportId: 1, date: -1, createdAt: -1 });
ProgressEntrySchema.index({ workspaceId: 1, projectId: 1, date: -1 });
ProgressEntrySchema.index({ searchText: "text" }, { name: "progress_text" });

/** Keeps `searchText` in sync with the values on every save. */
ProgressEntrySchema.pre("save", function (next) {
  const values = (this.values ?? {}) as Record<string, string>;
  this.searchText = Object.values(values).filter(Boolean).join(" \n ");
  next();
});

export const ProgressEntry: Model<IProgressEntry> =
  mongoose.models.ProgressEntry || mongoose.model<IProgressEntry>("ProgressEntry", ProgressEntrySchema);
