import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { File, IFile } from "@/infrastructure/database/models/File";
import { Folder } from "@/infrastructure/database/models/Folder";
import { Project } from "@/infrastructure/database/models/Project";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { StorageProvider, cloudinaryStorage } from "@/infrastructure/storage/cloudinary";
import { ConflictError, ForbiddenError, NotFoundError, PayloadTooLargeError, ValidationError } from "@/lib/errors";
import type { AccessScope } from "@/lib/security/access-scope";
import { containsRegex } from "@/lib/validation";
import { slugify } from "@/lib/utils";
import { env } from "@/lib/config/env";
import { ACCEPTED_EXTENSIONS, extensionOf, fileTypeFor } from "@/modules/ingestion/file-types";

type Id = mongoose.Types.ObjectId;

const UPLOAD_WINDOW_MS = 60 * 60 * 1000;
export const DOWNLOAD_URL_TTL_SECONDS = 300;

export interface UploadRequest {
  filename: string;
  size: number;
  folderId?: string;
  /** SHA-256 hex computed in the browser; used only for an early duplicate warning. */
  checksum?: string;
}

type FileRow = Pick<IFile, "_id" | "originalFilename" | "extension" | "mimeType" | "fileSize" | "projectId" | "folderId" | "ownerId" | "ingestion" | "lifecycle" | "createdAt">;

/** Browser-safe view of a file: no Cloudinary identifiers or URLs. */
export function toFileView(f: FileRow) {
  const owner = f.ownerId as unknown as { _id?: Id; name?: string };
  const project = f.projectId as unknown as { _id?: Id; name?: string };
  return {
    id: f._id.toString(),
    filename: f.originalFilename,
    extension: f.extension,
    mimeType: f.mimeType,
    size: f.fileSize,
    projectId: (project?._id ?? f.projectId).toString(),
    projectName: project?.name,
    folderId: f.folderId?.toString(),
    ownerId: (owner?._id ?? f.ownerId).toString(),
    ownerName: owner?.name,
    lifecycle: f.lifecycle,
    ingestion: {
      status: f.ingestion?.status ?? "queued",
      knowledgeStatus: f.ingestion?.knowledgeStatus,
      error: f.ingestion?.error,
      errorCode: f.ingestion?.errorCode,
      attempts: f.ingestion?.attempts ?? 0,
      pageCount: f.ingestion?.pageCount,
      chunkCount: f.ingestion?.chunkCount,
      knowledgeCount: f.ingestion?.knowledgeCount,
      truncated: f.ingestion?.truncated,
      completedAt: f.ingestion?.completedAt,
    },
    createdAt: f.createdAt,
  };
}

export type FileView = ReturnType<typeof toFileView>;

const VIEW_FIELDS = "originalFilename extension mimeType fileSize projectId folderId ownerId ingestion lifecycle createdAt";

/**
 * Uploaded project documents. Bytes go straight from the browser to Cloudinary with a
 * short-lived signature; the Cloudinary public_id is generated here from the authenticated
 * user and project, never taken from the client.
 */
export class FileService {
  constructor(private readonly storage: StorageProvider = cloudinaryStorage) {}

  isConfigured(): boolean {
    return this.storage.isConfigured();
  }

  async createUploadIntent(scope: AccessScope, projectId: Id, request: UploadRequest) {
    const filename = request.filename.trim().replace(/[\\/]/g, "_").slice(0, 255);
    if (!filename) throw new ValidationError("Filename is required");
    const type = fileTypeFor(filename);
    if (!type) {
      throw new ValidationError(`'.${extensionOf(filename) || "?"}' files are not supported. Allowed: ${ACCEPTED_EXTENSIONS.join(", ")}.`, { allowed: ACCEPTED_EXTENSIONS });
    }
    if (!Number.isFinite(request.size) || request.size <= 0) throw new ValidationError("File is empty");
    if (request.size > env.fileMaxBytes) {
      throw new PayloadTooLargeError(`File exceeds the ${Math.round(env.fileMaxBytes / 1024 / 1024)} MB limit`, "FILE_TOO_LARGE");
    }
    if (!(await Project.exists({ _id: projectId, workspaceId: scope.workspaceId }))) throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");

    if (request.checksum) {
      const duplicate = await File.findOne({ workspaceId: scope.workspaceId, projectId, lifecycle: "active", status: "ready", $or: [{ checksum: request.checksum }, { clientChecksum: request.checksum }] })
        .select("originalFilename")
        .lean();
      if (duplicate) throw new ConflictError(`This file is already in the project as "${duplicate.originalFilename}".`, "DUPLICATE_FILE", { fileId: duplicate._id.toString() });
    }

    let folderId: Id | undefined;
    if (request.folderId) {
      const folder = await Folder.findOne({ _id: request.folderId, workspaceId: scope.workspaceId, projectId }).select("_id").lean();
      if (!folder) throw new NotFoundError("Folder not found", "FOLDER_NOT_FOUND");
      folderId = folder._id;
    }

    const extension = extensionOf(filename);
    const assetFolder = `WorkVault/${scope.userId.toString()}/${projectId.toString()}/${folderId?.toString() ?? "root"}`;
    // Raw assets keep their extension in the public_id so downloads have a usable filename.
    const publicId = `${assetFolder}/${crypto.randomBytes(12).toString("hex")}${type.resourceType === "raw" ? `.${extension}` : ""}`;
    const upload = this.storage.createSignedUpload({ publicId, assetFolder, resourceType: type.resourceType });

    const file = await File.create({
      originalFilename: filename,
      extension,
      publicId,
      assetFolder,
      resourceType: type.resourceType,
      deliveryType: "authenticated",
      mimeType: type.mimeType,
      fileSize: request.size,
      clientChecksum: request.checksum,
      ownerId: scope.userId,
      workspaceId: scope.workspaceId,
      projectId,
      folderId,
      status: "pending",
      lifecycle: "active",
      ingestion: { status: type.extractable ? "queued" : "not_applicable", attempts: 0 },
      uploadExpiresAt: new Date(Date.now() + UPLOAD_WINDOW_MS),
    });

    return { fileId: file._id.toString(), upload, maxBytes: env.fileMaxBytes };
  }

  /**
   * Confirms an upload: the Cloudinary response signature is verified, and the real size and
   * format are read back from Cloudinary rather than trusted from the browser.
   */
  async finalizeUpload(scope: AccessScope, fileId: Id, input: { publicId: string; version: string; signature: string }) {
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, ownerId: scope.userId, lifecycle: "active" });
    if (!file) throw new NotFoundError("Upload not found", "FILE_NOT_FOUND");
    if (file.status === "ready") return toFileView(file);
    if (file.status !== "pending") throw new ConflictError("Upload is no longer pending", "UPLOAD_NOT_PENDING");
    if (file.uploadExpiresAt && file.uploadExpiresAt < new Date()) throw new ConflictError("Upload window expired. Please upload again.", "UPLOAD_EXPIRED");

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
    file.assetId = asset.assetId;
    file.assetVersion = asset.version;
    file.uploadExpiresAt = undefined;
    await file.save();

    await AuditLog.create({
      actorId: scope.userId,
      action: "FILE_UPLOADED",
      targetType: "FILE",
      targetId: file._id,
      workspaceId: scope.workspaceId,
      metadata: { projectId: file.projectId.toString(), size: asset.bytes },
    });
    return toFileView(file);
  }

  /** The document library: active, verified files only. */
  async listFiles(
    scope: AccessScope,
    options: { projectId?: Id; folderId?: Id | "root"; search?: string; ingestion?: string; page?: number; limit?: number } = {}
  ) {
    const query: Record<string, unknown> = { workspaceId: scope.workspaceId, lifecycle: "active", status: "ready" };
    if (options.projectId) query.projectId = options.projectId;
    if (options.folderId === "root") query.folderId = { $exists: false };
    else if (options.folderId) query.folderId = options.folderId;
    if (options.search?.trim()) query.originalFilename = containsRegex(options.search);
    if (options.ingestion) query["ingestion.status"] = options.ingestion;

    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
    const [files, total] = await Promise.all([
      File.find(query).select(VIEW_FIELDS).populate("ownerId", "name").populate("projectId", "name").sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      File.countDocuments(query),
    ]);
    return { files: files.map((f) => toFileView(f as FileRow)), total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async getFile(scope: AccessScope, fileId: Id) {
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: "active" }).select(VIEW_FIELDS).populate("ownerId", "name").populate("projectId", "name").lean();
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
    return toFileView(file as FileRow);
  }

  /** Short-lived signed URL, issued only after the workspace check. */
  async getDownloadUrl(scope: AccessScope, fileId: Id) {
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: "active", status: "ready" }).select("publicId resourceType format originalFilename").lean();
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
    const expiresAt = Math.floor(Date.now() / 1000) + DOWNLOAD_URL_TTL_SECONDS;
    const url = this.storage.createDownloadUrl({ publicId: file.publicId, resourceType: file.resourceType, format: file.resourceType === "raw" ? undefined : file.format, expiresAt });
    return { url, filename: file.originalFilename, expiresAt: new Date(expiresAt * 1000) };
  }

  /** Queues a file for (re)processing, e.g. after a failure or once a duplicate's original is gone. */
  async requeue(scope: AccessScope, fileId: Id) {
    const res = await File.updateOne(
      { _id: fileId, workspaceId: scope.workspaceId, lifecycle: "active", status: "ready", "ingestion.status": { $in: ["failed", "duplicate", "no_text", "completed"] } },
      { $set: { "ingestion.status": "queued", "ingestion.attempts": 0 }, $unset: { "ingestion.error": 1, "ingestion.errorCode": 1 } }
    );
    if (res.matchedCount === 0) {
      if (!(await File.exists({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: "active" }))) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
      throw new ConflictError("This file is already queued or being processed.", "INGESTION_IN_PROGRESS");
    }
  }

  async createFolder(scope: AccessScope, projectId: Id, name: string) {
    const slug = slugify(name);
    if (!slug) throw new ValidationError("Folder name must contain letters or numbers");
    try {
      const folder = await Folder.create({ name, slug, workspaceId: scope.workspaceId, projectId, createdBy: scope.userId });
      return { id: folder._id.toString(), name: folder.name };
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new ConflictError("A folder with this name already exists", "FOLDER_EXISTS");
      throw err;
    }
  }

  async listFolders(scope: AccessScope, projectId: Id) {
    const [folders, counts] = await Promise.all([
      Folder.find({ workspaceId: scope.workspaceId, projectId }).select("name createdAt").sort({ name: 1 }).lean(),
      File.aggregate<{ _id: Id | null; count: number }>([
        { $match: { workspaceId: scope.workspaceId, projectId, lifecycle: "active", status: "ready" } },
        { $group: { _id: "$folderId", count: { $sum: 1 } } },
      ]),
    ]);
    const countBy = new Map(counts.map((c) => [c._id?.toString() ?? "root", c.count]));
    return { rootCount: countBy.get("root") ?? 0, folders: folders.map((f) => ({ id: f._id.toString(), name: f.name, fileCount: countBy.get(f._id.toString()) ?? 0 })) };
  }
}

export const fileService = new FileService();
