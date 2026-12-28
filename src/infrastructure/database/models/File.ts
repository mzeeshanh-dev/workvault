import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Upload state:
 * - `pending`: upload signature issued, browser upload not yet confirmed
 * - `ready`:   upload verified against Cloudinary
 * - `failed`:  verification failed (asset removed or never arrived)
 */
export type FileStatus = "pending" | "ready" | "failed";

/**
 * Deletion state machine (MongoDB and Cloudinary share no transaction):
 *
 *   active → deletion_pending → (Cloudinary asset destroyed) → storage_deleted → (chunks/knowledge removed) → deleted
 *
 * Anything other than `active` is invisible to the library and to the assistant immediately.
 * Each step is idempotent, so a retry continues from the recorded state.
 */
export type FileLifecycle = "active" | "deletion_pending" | "storage_deleted" | "deleted";

/**
 * Text extraction + knowledge extraction state.
 * - `not_applicable`: stored only (images); nothing to extract
 * - `queued` / `processing`: waiting for / holding the processing lease
 * - `completed`: text chunks saved (knowledge extraction status is tracked separately)
 * - `no_text`: the file has no machine-readable text (e.g. a scanned PDF)
 * - `duplicate`: identical content already exists in this project; not indexed twice
 * - `failed`: the last attempt failed; can be retried
 */
export type IngestionStatus = "not_applicable" | "queued" | "processing" | "completed" | "no_text" | "duplicate" | "failed";
export type KnowledgeStatus = "pending" | "completed" | "failed" | "skipped";

export const INGESTION_STATUSES: IngestionStatus[] = ["not_applicable", "queued", "processing", "completed", "no_text", "duplicate", "failed"];

export interface IIngestionState {
  status: IngestionStatus;
  knowledgeStatus?: KnowledgeStatus;
  attempts: number;
  error?: string;
  errorCode?: string;
  leaseUntil?: Date;
  startedAt?: Date;
  completedAt?: Date;
  pageCount?: number;
  chunkCount?: number;
  knowledgeCount?: number;
  charCount?: number;
  /** True when the extracted text exceeded the processing limit and was cut. */
  truncated?: boolean;
  model?: string;
}

export interface IDeletionState {
  requestedAt: Date;
  /** Absent when the system started the deletion (expired, never-confirmed upload). */
  requestedBy?: mongoose.Types.ObjectId;
  attempts: number;
  lastError?: string;
  storageDeletedAt?: Date;
  completedAt?: Date;
}

export interface IFile extends Document {
  _id: mongoose.Types.ObjectId;
  originalFilename: string;
  extension: string;
  /** Cloudinary public_id (includes the folder path). Server-generated, never client-supplied. */
  publicId: string;
  /** Cloudinary asset_id, recorded after the upload is verified. */
  assetId?: string;
  assetFolder: string; // WorkVault/{userId}/{projectId}/{folderId|root}
  resourceType: "image" | "raw";
  deliveryType: "authenticated";
  format?: string;
  mimeType: string;
  fileSize: number; // bytes, as reported by Cloudinary after upload
  /** SHA-256 of the actual bytes, computed by the server during ingestion. */
  checksum?: string;
  /** SHA-256 reported by the browser before upload (early duplicate check only; not trusted). */
  clientChecksum?: string;
  ownerId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  folderId?: mongoose.Types.ObjectId;
  assetVersion?: string;
  status: FileStatus;
  uploadExpiresAt?: Date;
  lifecycle: FileLifecycle;
  ingestion: IIngestionState;
  deletion?: IDeletionState;
  createdAt: Date;
  updatedAt: Date;
}

const IngestionSchema = new Schema<IIngestionState>(
  {
    status: { type: String, enum: INGESTION_STATUSES, default: "queued" },
    knowledgeStatus: { type: String, enum: ["pending", "completed", "failed", "skipped"] },
    attempts: { type: Number, default: 0 },
    error: String,
    errorCode: String,
    leaseUntil: Date,
    startedAt: Date,
    completedAt: Date,
    pageCount: Number,
    chunkCount: Number,
    knowledgeCount: Number,
    charCount: Number,
    truncated: Boolean,
    model: String,
  },
  { _id: false }
);

const DeletionSchema = new Schema<IDeletionState>(
  {
    requestedAt: { type: Date, required: true },
    requestedBy: { type: Schema.Types.ObjectId, ref: "User" },
    attempts: { type: Number, default: 0 },
    lastError: String,
    storageDeletedAt: Date,
    completedAt: Date,
  },
  { _id: false }
);

const FileSchema = new Schema<IFile>(
  {
    originalFilename: { type: String, required: true, trim: true, maxlength: 255 },
    extension: { type: String, required: true, lowercase: true },
    publicId: { type: String, required: true, unique: true },
    assetId: String,
    assetFolder: { type: String, required: true },
    resourceType: { type: String, enum: ["image", "raw"], required: true, default: "raw" },
    deliveryType: { type: String, enum: ["authenticated"], required: true, default: "authenticated" },
    format: String,
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 0 },
    checksum: String,
    clientChecksum: String,
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    folderId: { type: Schema.Types.ObjectId, ref: "Folder" },
    assetVersion: String,
    status: { type: String, enum: ["pending", "ready", "failed"], default: "pending" },
    uploadExpiresAt: Date,
    lifecycle: { type: String, enum: ["active", "deletion_pending", "storage_deleted", "deleted"], default: "active" },
    ingestion: { type: IngestionSchema, default: () => ({ status: "queued", attempts: 0 }) },
    deletion: { type: DeletionSchema },
  },
  { timestamps: true }
);

FileSchema.index({ workspaceId: 1, projectId: 1, lifecycle: 1, status: 1, createdAt: -1 });
FileSchema.index({ workspaceId: 1, lifecycle: 1, status: 1, createdAt: -1 });
// Duplicate detection within a project.
FileSchema.index({ workspaceId: 1, projectId: 1, checksum: 1 }, { partialFilterExpression: { checksum: { $type: "string" } } });
FileSchema.index({ workspaceId: 1, projectId: 1, clientChecksum: 1 }, { partialFilterExpression: { clientChecksum: { $type: "string" } } });
// Maintenance sweeps: unfinished deletions and ingestion.
FileSchema.index({ lifecycle: 1, updatedAt: 1 });
FileSchema.index({ "ingestion.status": 1, "ingestion.leaseUntil": 1 });
FileSchema.index({ originalFilename: "text" }, { name: "file_name_text" });

export const File: Model<IFile> = mongoose.models.File || mongoose.model<IFile>("File", FileSchema);
