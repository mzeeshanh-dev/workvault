import mongoose, { Schema, Document, Model } from "mongoose";
import { ISourceLocation, SourceLocationSchema } from "./DocumentChunk";

/**
 * What a statement in a document is. The distinction between a documented completion claim and
 * planned/proposed work is the point of this model: a requirements document must not become
 * a record of implemented work.
 */
export type KnowledgeType =
  | "implemented"
  | "planned"
  | "proposed"
  | "decision"
  | "bug_and_fix"
  | "technical_detail"
  | "api"
  | "database"
  | "technology"
  | "milestone"
  | "pending"
  | "reference";

export const KNOWLEDGE_TYPES: KnowledgeType[] = [
  "implemented",
  "planned",
  "proposed",
  "decision",
  "bug_and_fix",
  "technical_detail",
  "api",
  "database",
  "technology",
  "milestone",
  "pending",
  "reference",
];

/**
 * - `documented_claim`: the document states it as done ("X was completed")
 * - `stated`:           a factual statement in the document (architecture, API, schema)
 * - `intent`:           plans, proposals, considerations — not evidence of implementation
 * - `uncertain`:        the AI could not tell
 */
export type Verification = "documented_claim" | "stated" | "intent" | "uncertain";
export const VERIFICATIONS: Verification[] = ["documented_claim", "stated", "intent", "uncertain"];

/** One AI-extracted statement from an uploaded file, always traceable to its source. */
export interface IKnowledgeItem extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  /** The single source that owns this item; it is deleted with the file. */
  fileId: mongoose.Types.ObjectId;
  type: KnowledgeType;
  statement: string;
  /** Verbatim supporting text from the document. */
  excerpt: string;
  location: ISourceLocation;
  verification: Verification;
  confidence: number;
  topics: string[];
  /** Groq model that extracted the item. */
  aiModel?: string;
  createdAt: Date;
}

const KnowledgeItemSchema = new Schema<IKnowledgeItem>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    fileId: { type: Schema.Types.ObjectId, ref: "File", required: true },
    type: { type: String, enum: KNOWLEDGE_TYPES, required: true },
    statement: { type: String, required: true, maxlength: 1000 },
    excerpt: { type: String, default: "", maxlength: 1500 },
    location: { type: SourceLocationSchema, required: true },
    verification: { type: String, enum: VERIFICATIONS, default: "uncertain" },
    confidence: { type: Number, min: 0, max: 1, default: 0.5 },
    topics: { type: [String], default: [] },
    aiModel: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

KnowledgeItemSchema.index({ fileId: 1 });
KnowledgeItemSchema.index({ workspaceId: 1, projectId: 1, type: 1 });
KnowledgeItemSchema.index({ statement: "text", excerpt: "text", topics: "text" }, { name: "knowledge_text", weights: { statement: 5, topics: 4, excerpt: 1 } });

export const KnowledgeItem: Model<IKnowledgeItem> =
  mongoose.models.KnowledgeItem || mongoose.model<IKnowledgeItem>("KnowledgeItem", KnowledgeItemSchema);
