import "server-only";
import mongoose from "mongoose";
import { File, FileLifecycle, IFile } from "@/infrastructure/database/models/File";
import { DocumentChunk } from "@/infrastructure/database/models/DocumentChunk";
import { KnowledgeItem } from "@/infrastructure/database/models/KnowledgeItem";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { StorageProvider, cloudinaryStorage } from "@/infrastructure/storage/cloudinary";
import { NotFoundError } from "@/lib/errors";
import { AccessScope, assertCanModify } from "@/lib/security/access-scope";
import { logger } from "@/lib/logger";

type Id = mongoose.Types.ObjectId;

export interface DeletionResult {
  fileId: string;
  state: FileLifecycle;
  /** True only when the whole lifecycle finished (Cloudinary asset and derived records removed). */
  completed: boolean;
  storageRemoved: boolean;
  error?: string;
}

const PENDING: FileLifecycle[] = ["deletion_pending", "storage_deleted"];

/**
 * Deletes an uploaded file across Cloudinary and MongoDB, which share no transaction:
 *
 *   active ─► deletion_pending ─(destroy asset; "not found" counts as done)─► storage_deleted
 *          ─(delete chunks + knowledge owned by the file)─► deleted
 *
 * The first transition happens before anything else, so the file and its knowledge disappear
 * from the library and the assistant immediately. Each later step is idempotent and its
 * failure is recorded; `advance` resumes from the stored state (user retry or maintenance
 * sweep). Progress entries and notes are never touched — only records owned by the file.
 */
export class FileDeletionService {
  constructor(private readonly storage: StorageProvider = cloudinaryStorage) {}

  async requestDeletion(scope: AccessScope, fileId: Id): Promise<DeletionResult> {
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: { $ne: "deleted" } });
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
    assertCanModify(scope, file.ownerId, "this file");

    if (file.lifecycle === "active") {
      await File.updateOne(
        { _id: file._id, lifecycle: "active" },
        { $set: { lifecycle: "deletion_pending", deletion: { requestedAt: new Date(), requestedBy: scope.userId, attempts: 0 } } }
      );
      await AuditLog.create({ actorId: scope.userId, action: "FILE_DELETION_REQUESTED", targetType: "FILE", targetId: file._id, workspaceId: scope.workspaceId });
    }
    return this.advance(file._id);
  }

  /** User-triggered retry of an unfinished deletion. */
  async retry(scope: AccessScope, fileId: Id): Promise<DeletionResult> {
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: { $in: PENDING } }).select("ownerId").lean();
    if (!file) throw new NotFoundError("No unfinished deletion for this file", "FILE_NOT_FOUND");
    assertCanModify(scope, file.ownerId, "this file");
    return this.advance(file._id);
  }

  /** Runs the remaining steps of the state machine for one file. */
  async advance(fileId: Id): Promise<DeletionResult> {
    const load = async () => {
      const found = await File.findById(fileId);
      if (!found) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
      return found;
    };
    let file = await load();
    let storageRemoved = file.lifecycle === "storage_deleted" || file.lifecycle === "deleted";

    if (file.lifecycle === "deletion_pending") {
      try {
        // "not_found" (already deleted, or never uploaded) counts as success.
        await this.storage.deleteAsset(file.publicId, file.resourceType);
        await File.updateOne(
          { _id: file._id, lifecycle: "deletion_pending" },
          { $set: { lifecycle: "storage_deleted", "deletion.storageDeletedAt": new Date() }, $unset: { "deletion.lastError": 1 } }
        );
        storageRemoved = true;
        file = await load();
      } catch (err) {
        return this.recordFailure(file, `Cloudinary deletion failed: ${(err as Error).message}`, false);
      }
    }

    if (file.lifecycle === "storage_deleted") {
      try {
        await Promise.all([DocumentChunk.deleteMany({ fileId: file._id }), KnowledgeItem.deleteMany({ fileId: file._id })]);
        const res = await File.updateOne(
          { _id: file._id, lifecycle: "storage_deleted" },
          { $set: { lifecycle: "deleted", "deletion.completedAt": new Date() }, $unset: { "deletion.lastError": 1, ingestion: 1 } }
        );
        file = await load();
        if (res.modifiedCount > 0) {
          await AuditLog.create({ action: "FILE_DELETED", targetType: "FILE", targetId: file._id, workspaceId: file.workspaceId, actorId: file.deletion?.requestedBy });
        }
      } catch (err) {
        return this.recordFailure(file, `Database cleanup failed: ${(err as Error).message}`, true);
      }
    }

    return { fileId: file._id.toString(), state: file.lifecycle, completed: file.lifecycle === "deleted", storageRemoved };
  }

  private async recordFailure(file: IFile, message: string, storageRemoved: boolean): Promise<DeletionResult> {
    logger.warn("File deletion step failed; will retry", { fileId: file._id.toString(), state: file.lifecycle, message });
    await File.updateOne({ _id: file._id }, { $set: { "deletion.lastError": message.slice(0, 300) }, $inc: { "deletion.attempts": 1 } }).catch(() => undefined);
    return { fileId: file._id.toString(), state: file.lifecycle, completed: false, storageRemoved, error: message };
  }

  /** Marks every active file of a project for deletion and advances what fits in this request. */
  async deleteAllForProject(scope: AccessScope, projectId: Id) {
    await File.updateMany(
      { workspaceId: scope.workspaceId, projectId, lifecycle: "active" },
      { $set: { lifecycle: "deletion_pending", deletion: { requestedAt: new Date(), requestedBy: scope.userId, attempts: 0 } } }
    );
    const pending = await File.find({ workspaceId: scope.workspaceId, projectId, lifecycle: { $in: PENDING } }).select("_id").limit(50).lean();
    let completed = 0;
    for (const f of pending) if ((await this.advance(f._id)).completed) completed++;
    const remaining = await File.countDocuments({ workspaceId: scope.workspaceId, projectId, lifecycle: { $in: PENDING } });
    return { filesDeleted: completed, filesPendingCleanup: remaining };
  }

  /**
   * Maintenance sweep: resumes unfinished deletions and removes uploads that were never
   * confirmed within their window (their asset may exist in Cloudinary).
   */
  async sweep(limit = 20): Promise<{ attempted: number; completed: number }> {
    const now = new Date();
    await File.updateMany(
      { lifecycle: "active", status: "pending", uploadExpiresAt: { $lt: now } },
      { $set: { lifecycle: "deletion_pending", status: "failed", deletion: { requestedAt: now, attempts: 0 } } }
    );
    const files = await File.find({ lifecycle: { $in: PENDING }, updatedAt: { $lt: new Date(now.getTime() - 15_000) } }).select("_id").sort({ updatedAt: 1 }).limit(limit).lean();
    let completed = 0;
    for (const f of files) if ((await this.advance(f._id)).completed) completed++;
    return { attempted: files.length, completed };
  }
}

export const fileDeletionService = new FileDeletionService();
