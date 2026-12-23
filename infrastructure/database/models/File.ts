import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * - `pending`: upload signature issued, browser upload not yet confirmed
 * - `ready`:   upload verified against Cloudinary and available for download
 * - `failed`:  upload verification failed (asset removed or never arrived)
 */
export type FileStatus = "pending" | "ready" | "failed";

export interface IFile extends Document {
  _id: mongoose.Types.ObjectId;
  originalFilename: string;
  publicId: string; // Cloudinary public_id (includes the folder path)
  assetFolder: string; // WorkVault/{userId}/{projectId}/{folderId|root}
  resourceType: "image" | "raw";
  deliveryType: "authenticated";
  format?: string;
  mimeType: string;
  fileSize: number; // bytes, as reported by Cloudinary after upload
  ownerId: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  folderId?: mongoose.Types.ObjectId;
  assetVersion?: string;
  status: FileStatus;
  uploadExpiresAt?: Date;
  isDeleted: boolean;
  deletedAt?: Date;
  /** Set when MongoDB marked the file deleted but Cloudinary deletion failed and must be retried. */
  storageCleanupPending: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const FileSchema = new Schema<IFile>(
  {
    originalFilename: { type: String, required: true, trim: true, maxlength: 255 },
    publicId: { type: String, required: true, unique: true },
    assetFolder: { type: String, required: true },
    resourceType: { type: String, enum: ["image", "raw"], required: true, default: "raw" },
    deliveryType: { type: String, enum: ["authenticated"], required: true, default: "authenticated" },
    format: { type: String },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true, min: 0 },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    folderId: { type: Schema.Types.ObjectId, ref: "Folder" },
    assetVersion: { type: String },
    status: { type: String, enum: ["pending", "ready", "failed"], default: "pending" },
    uploadExpiresAt: { type: Date },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date },
    storageCleanupPending: { type: Boolean, default: false },
  },
  { timestamps: true }
);

FileSchema.index({ workspaceId: 1, projectId: 1, isDeleted: 1, status: 1, createdAt: -1 });
FileSchema.index({ workspaceId: 1, isDeleted: 1, status: 1, createdAt: -1 });
FileSchema.index({ storageCleanupPending: 1 }, { partialFilterExpression: { storageCleanupPending: true } });

export const File: Model<IFile> = mongoose.models.File || mongoose.model<IFile>("File", FileSchema);
