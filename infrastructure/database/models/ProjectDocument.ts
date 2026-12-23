import mongoose, { Schema, Document, Model } from "mongoose";

export type DocumentStatus = "draft" | "published" | "archived";

/** Documentation and stakeholder registers are rich-text documents; progress lives in ProgressReport. */
export const DOCUMENT_CATEGORIES = ["documentation", "stakeholders"] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_TYPES = ["general", "overview", "architecture", "decision", "meeting", "research", "progress"] as const;

export interface IProjectDocument extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  title: string;
  category: DocumentCategory;
  /** Built-in template id (e.g. `builtin:software-project`) or a DocumentTemplate _id. */
  templateId?: string;
  type?: string;
  content: Record<string, unknown>; // Tiptap JSON — the source of truth
  plainText?: string; // Derived server-side from `content`, used for previews and search
  wordCount: number;
  status: DocumentStatus;
  /** Optimistic-concurrency counter. Incremented on every persisted change. */
  revision: number;
  /** Number of version snapshots taken (used to number the next snapshot). */
  versionCount: number;
  lastVersionAt?: Date;
  lastVersionHash?: string;
  archivedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ProjectDocumentSchema = new Schema<IProjectDocument>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, enum: DOCUMENT_CATEGORIES, default: "documentation" },
    templateId: { type: String, maxlength: 60 },
    type: { type: String, default: "general", trim: true, maxlength: 40 },
    content: {
      type: Schema.Types.Mixed,
      required: true,
      default: { type: "doc", content: [{ type: "paragraph" }] },
    },
    plainText: { type: String, default: "" },
    wordCount: { type: Number, default: 0 },
    status: { type: String, enum: ["draft", "published", "archived"], default: "draft" },
    revision: { type: Number, default: 1, min: 1 },
    versionCount: { type: Number, default: 0 },
    lastVersionAt: { type: Date },
    lastVersionHash: { type: String },
    archivedAt: { type: Date },
  },
  { timestamps: true, minimize: false }
);

// Tenant-scoped listing indexes (workspace first, so every query is bounded by tenant).
ProjectDocumentSchema.index({ workspaceId: 1, projectId: 1, category: 1, status: 1, updatedAt: -1 });
ProjectDocumentSchema.index({ workspaceId: 1, status: 1, updatedAt: -1 });
// Keyword search for the records assistant (no embeddings / vector store).
ProjectDocumentSchema.index({ title: "text", plainText: "text" }, { name: "document_text", weights: { title: 5, plainText: 1 } });

export const ProjectDocument: Model<IProjectDocument> =
  mongoose.models.ProjectDocument || mongoose.model<IProjectDocument>("ProjectDocument", ProjectDocumentSchema);
