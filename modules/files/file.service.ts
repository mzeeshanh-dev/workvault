import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { File, IFile } from "@/infrastructure/database/models/File";
import { Folder } from "@/infrastructure/database/models/Folder";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { ResourceType, StorageProvider, cloudinaryStorage } from "@/infrastructure/storage/cloudinary";
import { ForbiddenError, NotFoundError, PayloadTooLargeError, ValidationError, ConflictError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";
import { slugify } from "@/lib/utils";
import { env } from "@/lib/config/env";
import { logger } from "@/lib/logger";

type Id = mongoose.Types.ObjectId;

/** MIME type → canonical extension. Anything not listed is rejected. */
export const ALLOWED_MIME_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "application/json": "json",
  "application/zip": "zip",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
export const DOWNLOAD_URL_TTL_SECONDS = 300;

export interface UploadRequest {
  filename: string;
  mimeType: string;
  size: number;
  folderId?: string;
}

export interface Actor {
  userId: Id;
  workspaceId: Id;
  canManageAll: boolean; // workspace owner/admin
}

function publicFile(f: Pick<IFile, "_id" | "originalFilename" | "mimeType" | "fileSize" | "format" | "projectId" | "folderId" | "ownerId" | "createdAt">) {
  return {
    id: f._id.toString(),
    filename: f.originalFilename,
    mimeType: f.mimeType,
    size: f.fileSize,
    format: f.format,
    projectId: f.projectId,
    folderId: f.folderId,
    owner: f.ownerId,
    createdAt: f.createdAt,
  };
}

export class FileService {
  constructor(private readonly storage: StorageProvider = cloudinaryStorage) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  /**
   * Validates the request and returns a short-lived signed upload. The browser uploads directly
   * to Cloudinary; no file bytes pass through the Next.js function.
   *
   * The storage path is derived from the authenticated user, never from client input:
   * `WorkVault/{userId}/{projectId}/{folderId|root}/{random}`.
   */
  async createUploadIntent(actor: Actor, projectId: Id, request: UploadRequest) {
    const filename = request.filename.trim().slice(0, 255);
    if (!filename) throw new ValidationError("Filename is required");

    const extension = ALLOWED_MIME_TYPES[request.mimeType];
    if (!extension) {
      throw new ValidationError(`File type '${request.mimeType || "unknown"}' is not allowed`);
    }
    if (!Number.isFinite(request.size) || request.size <= 0) {
      throw new ValidationError("File is empty");
    }
    if (request.size > env.fileMaxBytes) {
      throw new PayloadTooLargeError(`File exceeds the ${Math.round(env.fileMaxBytes / 1024 / 1024)} MB limit`, "FILE_TOO_LARGE");
    }

    let folderId: Id | undefined;
    if (request.folderId) {
      const folder = await Folder.findOne({ _id: request.folderId, workspaceId: actor.workspaceId, projectId }).select("_id").lean();
      if (!folder) throw new NotFoundError("Folder not found", "FOLDER_NOT_FOUND");
      folderId = folder._id;
    }

    const resourceType: ResourceType = IMAGE_TYPES.has(request.mimeType) ? "image" : "raw";
    const assetFolder = `WorkVault/${actor.userId.toString()}/${projectId.toString()}/${folderId?.toString() ?? "root"}`;
    // Raw assets keep their extension in the public_id so downloads have a usable filename.
    const publicId = `${assetFolder}/${crypto.randomBytes(12).toString("hex")}${resourceType === "raw" ? `.${extension}` : ""}`;

    const upload = this.storage.createSignedUpload({ publicId, assetFolder, resourceType });

    const file = await File.create({
      originalFilename: filename,
      publicId,
      assetFolder,
      resourceType,
      deliveryType: "authenticated",
      mimeType: request.mimeType,
      fileSize: request.size,
      ownerId: actor.userId,
      workspaceId: actor.workspaceId,
      projectId,
      folderId,
      status: "pending",
      uploadExpiresAt: new Date(Date.now() + UPLOAD_WINDOW_MS),
    });

    return { fileId: file._id.toString(), upload, maxBytes: env.fileMaxBytes };
  }

  /**
   * Confirms an upload. The upload response signature is checked, and the asset's real size and
   * format are read back from Cloudinary rather than trusted from the browser.
   */
  async finalizeUpload(actor: Actor, fileId: Id, input: { publicId: string; version: string; signature: string }) {
    const file = await File.findOne({ _id: fileId, workspaceId: actor.workspaceId, ownerId: actor.userId, isDeleted: false });
    if (!file) throw new NotFoundError("Upload not found", "FILE_NOT_FOUND");
    if (file.status === "ready") return publicFile(file);
    if (file.status !== "pending") throw new ConflictError("Upload is no longer pending", "UPLOAD_NOT_PENDING");
    if (file.uploadExpiresAt && file.uploadExpiresAt < new Date()) {
      throw new ConflictError("Upload window expired. Please upload again.", "UPLOAD_EXPIRED");
    }

    if (input.publicId !== file.publicId || !this.storage.verifyUploadSignature(input)) {
      throw new ForbiddenError("Upload signature verification failed", "INVALID_UPLOAD_SIGNATURE");
    }

    const asset = await this.storage.getAsset(file.publicId, file.resourceType);
    if (!asset) {
      file.status = "failed";
      await file.save();
      throw new NotFoundError("Uploaded asset was not found in storage", "ASSET_NOT_FOUND");
    }

    if (asset.bytes > env.fileMaxBytes) {
      await this.storage.deleteAsset(file.publicId, file.resourceType).catch(() => "not_found");
      file.status = "failed";
      await file.save();
      throw new PayloadTooLargeError("Uploaded file exceeds the size limit and was removed", "FILE_TOO_LARGE");
    }

    file.status = "ready";
    file.fileSize = asset.bytes;
    file.format = asset.format;
    file.assetVersion = asset.version;
    file.uploadExpiresAt = undefined;
    await file.save();

    await AuditLog.create({
      actorId: actor.userId,
      action: "FILE_UPLOADED",
      targetType: "FILE",
      targetId: file._id,
      workspaceId: actor.workspaceId,
      metadata: { projectId: file.projectId.toString(), size: asset.bytes },
    });

    return publicFile(file);
  }

  async listFiles(
    workspaceId: Id,
    options: { projectId?: Id; folderId?: Id | "root"; search?: string; page?: number; limit?: number } = {}
  ) {
    const query: Record<string, unknown> = { workspaceId, isDeleted: false, status: "ready" };
    if (options.projectId) query.projectId = options.projectId;
    if (options.folderId === "root") query.folderId = { $exists: false };
    else if (options.folderId) query.folderId = options.folderId;
    if (options.search?.trim()) query.originalFilename = containsRegex(options.search);

    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

    const [files, total] = await Promise.all([
      File.find(query)
        .select("originalFilename mimeType fileSize format projectId folderId ownerId createdAt")
        .populate("ownerId", "name")
        .populate("projectId", "name")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      File.countDocuments(query),
    ]);

    return { files: files.map(publicFile), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  /** Issues a signed URL valid for five minutes. Authorization is the workspace check above it. */
  async getDownloadUrl(workspaceId: Id, fileId: Id) {
    const file = await File.findOne({ _id: fileId, workspaceId, isDeleted: false, status: "ready" })
      .select("publicId resourceType format originalFilename")
      .lean();
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");

    const expiresAt = Math.floor(Date.now() / 1000) + DOWNLOAD_URL_TTL_SECONDS;
    const url = this.storage.createDownloadUrl({
      publicId: file.publicId,
      resourceType: file.resourceType,
      format: file.resourceType === "raw" ? undefined : file.format,
      expiresAt,
    });
    return { url, filename: file.originalFilename, expiresAt: new Date(expiresAt * 1000) };
  }

  /**
   * Marks the record deleted first (so it disappears immediately), then removes the asset.
   * If Cloudinary fails, the record keeps `storageCleanupPending` for a later retry.
   */
  async deleteFile(actor: Actor, fileId: Id) {
    const file = await File.findOne({ _id: fileId, workspaceId: actor.workspaceId, isDeleted: false });
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
    if (!actor.canManageAll && !file.ownerId.equals(actor.userId)) {
      throw new ForbiddenError("Only the uploader or a workspace admin can delete this file", "FILE_DELETE_FORBIDDEN");
    }

    file.isDeleted = true;
    file.deletedAt = new Date();
    file.storageCleanupPending = true;
    await file.save();

    const removed = await this.removeFromStorage(file);

    await AuditLog.create({
      actorId: actor.userId,
      action: "FILE_DELETED",
      targetType: "FILE",
      targetId: file._id,
      workspaceId: actor.workspaceId,
      metadata: { storageRemoved: removed },
    });

    return { deleted: true, storageRemoved: removed };
  }

  async deleteAllForProject(workspaceId: Id, projectId: Id) {
    await File.updateMany(
      { workspaceId, projectId, isDeleted: false },
      { $set: { isDeleted: true, deletedAt: new Date(), storageCleanupPending: true } }
    );
    if (!this.storage.isConfigured()) {
      const pending = await File.countDocuments({ workspaceId, projectId, storageCleanupPending: true });
      return { filesRemoved: 0, filesPendingCleanup: pending };
    }
    return this.retryPendingCleanup({ workspaceId, projectId });
  }

  /** Retries storage deletion for records flagged `storageCleanupPending` and expires stale uploads. */
  async retryPendingCleanup(scope: { workspaceId?: Id; projectId?: Id } = {}) {
    const staleUploads = await File.find({ ...scope, status: "pending", uploadExpiresAt: { $lt: new Date() }, isDeleted: false })
      .select("_id")
      .limit(500)
      .lean();
    if (staleUploads.length > 0) {
      await File.updateMany(
        { _id: { $in: staleUploads.map((f) => f._id) } },
        { $set: { status: "failed", isDeleted: true, deletedAt: new Date(), storageCleanupPending: true } }
      );
    }

    const pending = await File.find({ ...scope, storageCleanupPending: true }).limit(500);
    let filesRemoved = 0;
    for (let i = 0; i < pending.length; i += 5) {
      const results = await Promise.all(pending.slice(i, i + 5).map((f) => this.removeFromStorage(f)));
      filesRemoved += results.filter(Boolean).length;
    }
    return { filesRemoved, filesPendingCleanup: pending.length - filesRemoved };
  }

  private async removeFromStorage(file: IFile): Promise<boolean> {
    try {
      await this.storage.deleteAsset(file.publicId, file.resourceType);
      await File.updateOne({ _id: file._id }, { $set: { storageCleanupPending: false } });
      return true;
    } catch (err) {
      logger.warn("Storage deletion failed; will retry", { fileId: file._id.toString() }, err);
      return false;
    }
  }

  async createFolder(actor: Actor, projectId: Id, name: string) {
    const slug = slugify(name);
    if (!slug) throw new ValidationError("Folder name must contain letters or numbers");
    try {
      const folder = await Folder.create({ name, slug, workspaceId: actor.workspaceId, projectId, createdBy: actor.userId });
      return { id: folder._id.toString(), name: folder.name };
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new ConflictError("A folder with this name already exists", "FOLDER_EXISTS");
      throw err;
    }
  }

  async listFolders(workspaceId: Id, projectId: Id) {
    const [folders, counts] = await Promise.all([
      Folder.find({ workspaceId, projectId }).select("name createdAt").sort({ name: 1 }).lean(),
      File.aggregate<{ _id: Id | null; count: number }>([
        { $match: { workspaceId, projectId, isDeleted: false, status: "ready" } },
        { $group: { _id: "$folderId", count: { $sum: 1 } } },
      ]),
    ]);
    const countBy = new Map(counts.map((c) => [c._id?.toString() ?? "root", c.count]));
    return {
      rootCount: countBy.get("root") ?? 0,
      folders: folders.map((f) => ({ id: f._id.toString(), name: f.name, fileCount: countBy.get(f._id.toString()) ?? 0 })),
    };
  }
}

export const fileService = new FileService();
