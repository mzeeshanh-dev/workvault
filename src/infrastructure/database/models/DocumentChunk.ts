import mongoose, { Schema, Document, Model } from "mongoose";

/** Where in the source file a chunk of text came from. */
export interface ISourceLocation {
  /** Human-readable, e.g. "Page 4", "Section: Authentication", "Sheet Products, rows 2–40". */
  label: string;
  page?: number;
  section?: string;
  sheet?: string;
  rowStart?: number;
  rowEnd?: number;
}

/**
 * Machine-readable text extracted from an uploaded file, split into bounded chunks with their
 * source location. Owned by exactly one file and deleted with it.
 */
export interface IDocumentChunk extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  fileId: mongoose.Types.ObjectId;
  ordinal: number;
  text: string;
  location: ISourceLocation;
  createdAt: Date;
}

export const SourceLocationSchema = new Schema<ISourceLocation>(
  {
    label: { type: String, required: true },
    page: Number,
    section: String,
    sheet: String,
    rowStart: Number,
    rowEnd: Number,
  },
  { _id: false }
);

const DocumentChunkSchema = new Schema<IDocumentChunk>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    fileId: { type: Schema.Types.ObjectId, ref: "File", required: true },
    ordinal: { type: Number, required: true },
    text: { type: String, required: true },
    location: { type: SourceLocationSchema, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

DocumentChunkSchema.index({ fileId: 1, ordinal: 1 }, { unique: true });
DocumentChunkSchema.index({ workspaceId: 1, projectId: 1 });
DocumentChunkSchema.index({ text: "text" }, { name: "chunk_text" });

export const DocumentChunk: Model<IDocumentChunk> =
  mongoose.models.DocumentChunk || mongoose.model<IDocumentChunk>("DocumentChunk", DocumentChunkSchema);
