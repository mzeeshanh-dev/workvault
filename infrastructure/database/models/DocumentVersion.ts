import mongoose, { Schema, Document, Model } from "mongoose";

export type VersionReason = "created" | "checkpoint" | "manual" | "restore" | "before_restore";

export interface IDocumentVersion extends Document {
  _id: mongoose.Types.ObjectId;
  documentId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  /** Sequential per document: 1, 2, 3 … */
  versionNumber: number;
  /** Document revision this snapshot was taken at. */
  revision: number;
  title: string;
  content: Record<string, unknown>;
  preview: string;
  wordCount: number;
  contentHash: string;
  reason: VersionReason;
  /** Legacy field from the first implementation; read as a fallback only. */
  sectionsSnapshot?: Array<{ title?: string; contentJson?: Record<string, unknown> }>;
  changeSummary?: string;
  savedBy: mongoose.Types.ObjectId;
  createdAt: Date;
}

const DocumentVersionSchema = new Schema<IDocumentVersion>(
  {
    documentId: { type: Schema.Types.ObjectId, ref: "ProjectDocument", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    versionNumber: { type: Number, required: true },
    revision: { type: Number, default: 0 },
    title: { type: String, default: "" },
    content: { type: Schema.Types.Mixed },
    preview: { type: String, default: "" },
    wordCount: { type: Number, default: 0 },
    contentHash: { type: String, default: "" },
    reason: { type: String, enum: ["created", "checkpoint", "manual", "restore", "before_restore"], default: "checkpoint" },
    sectionsSnapshot: { type: [Schema.Types.Mixed], default: undefined },
    changeSummary: { type: String },
    savedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: false, minimize: false }
);

DocumentVersionSchema.index({ documentId: 1, versionNumber: -1 }, { unique: true });
DocumentVersionSchema.index({ workspaceId: 1, documentId: 1 });

export const DocumentVersion: Model<IDocumentVersion> =
  mongoose.models.DocumentVersion || mongoose.model<IDocumentVersion>("DocumentVersion", DocumentVersionSchema);
