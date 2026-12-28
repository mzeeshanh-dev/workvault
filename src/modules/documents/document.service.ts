import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { ProjectDocument, IProjectDocument, DocumentStatus, DocumentCategory } from "@/infrastructure/database/models/ProjectDocument";
import { DocumentVersion, VersionReason } from "@/infrastructure/database/models/DocumentVersion";
import { Project } from "@/infrastructure/database/models/Project";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";
import {
  EMPTY_DOC,
  buildPreview,
  countWords,
  extractPlainText,
  validateTiptapDoc,
} from "@/lib/documents/tiptap";
import { templateToDoc } from "@/lib/documents/templates";
import { templateService } from "@/modules/templates/template.service";

type Id = mongoose.Types.ObjectId;

export interface CreateDocumentInput {
  projectId: Id;
  title: string;
  category?: DocumentCategory;
  templateId?: string;
  type?: string;
  content?: Record<string, unknown>;
  status?: Exclude<DocumentStatus, "archived">;
}

export interface UpdateDocumentInput {
  /** Revision the client last saw. The update is rejected with 409 if the stored revision differs. */
  expectedRevision: number;
  title?: string;
  type?: string;
  content?: Record<string, unknown>;
  status?: DocumentStatus;
  /** `manual` = explicit save (always checkpoints), `auto` = autosave (time-based checkpoint). */
  saveKind?: "auto" | "manual";
}

export interface ListDocumentsOptions {
  projectId?: Id;
  category?: DocumentCategory;
  /** `active` (default) = draft + published; `all` includes archived. */
  status?: "active" | "all" | DocumentStatus;
  type?: string;
  search?: string;
  page?: number;
  limit?: number;
}

/** Autosaves create at most one checkpoint per document per interval. */
export const CHECKPOINT_INTERVAL_MS = 10 * 60 * 1000;

const LIST_FIELDS = "title category templateId type status plainText wordCount revision createdBy updatedBy projectId createdAt updatedAt";

function hashSnapshot(title: string, content: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify({ title, content })).digest("hex");
}

function deriveText(content: Record<string, unknown>) {
  const error = validateTiptapDoc(content);
  if (error) throw new ValidationError(error);
  const plainText = extractPlainText(content);
  return { plainText, wordCount: countWords(plainText) };
}

export class DocumentService {
  /** Kept for callers/tests that need the derivation directly. */
  extractPlainText(node: unknown): string {
    return extractPlainText(node);
  }

  async createDocument(workspaceId: Id, userId: Id, input: CreateDocumentInput): Promise<IProjectDocument> {
    const title = input.title?.trim();
    if (!title) {
      throw new ValidationError("Document title is required");
    }

    const project = await Project.findOne({ _id: input.projectId, workspaceId }).select("_id status").lean();
    if (!project) {
      throw new NotFoundError("Project not found in this workspace", "PROJECT_NOT_FOUND");
    }

    const template = await templateService.resolve(workspaceId, input.templateId);
    if (input.templateId && !template) throw new NotFoundError("Template not found", "TEMPLATE_NOT_FOUND");
    const category = input.category ?? template?.category ?? "documentation";
    // New documents start with a centered H1 title, then the template sections (if any).
    const content = input.content ?? (templateToDoc(title, template ?? undefined) as unknown as Record<string, unknown>);
    const { plainText, wordCount } = deriveText(content as Record<string, unknown>);

    const doc = new ProjectDocument({
      workspaceId,
      projectId: input.projectId,
      createdBy: userId,
      updatedBy: userId,
      title,
      category,
      templateId: template?.id,
      type: input.type?.trim() || "general",
      content,
      plainText,
      wordCount,
      status: input.status || "draft",
      revision: 1,
    });
    await doc.save();

    await this.createVersion(doc, userId, "created");

    await AuditLog.create({
      actorId: userId,
      action: "DOCUMENT_CREATED",
      targetType: "DOCUMENT",
      targetId: doc._id,
      workspaceId,
      metadata: { title: doc.title, projectId: input.projectId.toString() },
    });

    return doc;
  }

  async listDocuments(workspaceId: Id, options: ListDocumentsOptions = {}) {
    const query: Record<string, unknown> = { workspaceId };

    if (options.projectId) query.projectId = options.projectId;
    if (options.category) query.category = options.category === "documentation" ? { $in: ["documentation", null] } : options.category;

    const status = options.status ?? "active";
    if (status === "active") query.status = { $ne: "archived" };
    else if (status !== "all") query.status = status;

    if (options.type) query.type = options.type;

    if (options.search?.trim()) {
      const regex = containsRegex(options.search);
      query.$or = [{ title: regex }, { plainText: regex }];
    }

    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(Math.max(1, options.limit ?? 20), 100);

    const [documents, total] = await Promise.all([
      ProjectDocument.find(query)
        .select(LIST_FIELDS)
        .populate("createdBy", "name")
        .populate("updatedBy", "name")
        .populate("projectId", "name slug")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ProjectDocument.countDocuments(query),
    ]);

    return {
      documents: documents.map((d) => ({ ...d, plainText: buildPreview(d.plainText ?? "") })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getDocument(workspaceId: Id, documentId: Id) {
    const doc = await ProjectDocument.findOne({ _id: documentId, workspaceId })
      .select("-lastVersionHash")
      .populate("createdBy", "name email")
      .populate("updatedBy", "name email")
      .populate("projectId", "name slug")
      .lean();

    if (!doc) {
      throw new NotFoundError("Document not found", "DOCUMENT_NOT_FOUND");
    }
    return doc;
  }

  /**
   * Applies an update only if `expectedRevision` matches the stored revision (optimistic
   * concurrency). A stale writer — another tab, or an out-of-order request — gets 409 and
   * nothing is overwritten.
   */
  async updateDocument(workspaceId: Id, documentId: Id, userId: Id, input: UpdateDocumentInput): Promise<IProjectDocument> {
    const set: Record<string, unknown> = { updatedBy: userId };
    const unset: Record<string, 1> = {};

    if (input.title !== undefined) {
      const trimmed = input.title.trim();
      if (!trimmed) throw new ValidationError("Document title cannot be empty");
      set.title = trimmed;
    }
    if (input.type !== undefined) set.type = input.type.trim() || "general";
    if (input.status !== undefined) {
      set.status = input.status;
      if (input.status === "archived") set.archivedAt = new Date();
      else unset.archivedAt = 1;
    }
    if (input.content !== undefined) {
      const { plainText, wordCount } = deriveText(input.content);
      set.content = input.content;
      set.plainText = plainText;
      set.wordCount = wordCount;
    }

    const updated = await ProjectDocument.findOneAndUpdate(
      { _id: documentId, workspaceId, revision: input.expectedRevision },
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}), $inc: { revision: 1 } },
      { returnDocument: "after" }
    );

    if (!updated) {
      const current = await ProjectDocument.findOne({ _id: documentId, workspaceId }).select("revision updatedAt").lean();
      if (!current) throw new NotFoundError("Document not found", "DOCUMENT_NOT_FOUND");
      throw new ConflictError(
        `This document was changed elsewhere (revision ${current.revision}, you have ${input.expectedRevision}). Reload to continue.`,
        "REVISION_CONFLICT",
        { currentRevision: current.revision, updatedAt: current.updatedAt }
      );
    }

    if (input.content !== undefined || input.title !== undefined) {
      await this.maybeCheckpoint(updated, userId, input.saveKind ?? "auto");
    }

    if (input.status !== undefined) {
      await AuditLog.create({
        actorId: userId,
        action: input.status === "archived" ? "DOCUMENT_ARCHIVED" : "DOCUMENT_STATUS_CHANGED",
        targetType: "DOCUMENT",
        targetId: updated._id,
        workspaceId,
        metadata: { status: input.status, revision: updated.revision },
      });
    }

    return updated;
  }

  /** Archives a document (soft delete). Idempotent. */
  async archiveDocument(workspaceId: Id, documentId: Id, userId: Id): Promise<{ archived: true }> {
    const doc = await ProjectDocument.findOneAndUpdate(
      { _id: documentId, workspaceId },
      { $set: { status: "archived", archivedAt: new Date(), updatedBy: userId }, $inc: { revision: 1 } },
      { returnDocument: "after", projection: { _id: 1, title: 1 } }
    );
    if (!doc) throw new NotFoundError("Document not found", "DOCUMENT_NOT_FOUND");

    await AuditLog.create({
      actorId: userId,
      action: "DOCUMENT_ARCHIVED",
      targetType: "DOCUMENT",
      targetId: doc._id,
      workspaceId,
      metadata: { title: doc.title },
    });
    return { archived: true };
  }

  async listVersions(workspaceId: Id, documentId: Id) {
    await this.assertExists(workspaceId, documentId);
    return DocumentVersion.find({ workspaceId, documentId })
      .select("versionNumber revision title preview wordCount reason savedBy createdAt")
      .populate("savedBy", "name")
      .sort({ versionNumber: -1 })
      .limit(200)
      .lean();
  }

  async getVersion(workspaceId: Id, documentId: Id, versionNumber: number) {
    const version = await DocumentVersion.findOne({ workspaceId, documentId, versionNumber })
      .populate("savedBy", "name")
      .lean();
    if (!version) throw new NotFoundError("Version not found", "VERSION_NOT_FOUND");

    // Snapshots written by the first implementation stored content in `sectionsSnapshot`.
    const legacy = version.sectionsSnapshot?.[0];
    return {
      ...version,
      title: version.title || legacy?.title || "",
      content: version.content ?? legacy?.contentJson ?? EMPTY_DOC,
      sectionsSnapshot: undefined,
    };
  }

  /**
   * Restores a snapshot as the new current content. The state being replaced is snapshotted
   * first (if it is not already), so a restore can itself be undone.
   */
  async restoreVersion(workspaceId: Id, documentId: Id, userId: Id, versionNumber: number, expectedRevision: number) {
    const version = await this.getVersion(workspaceId, documentId, versionNumber);
    const current = await ProjectDocument.findOne({ _id: documentId, workspaceId });
    if (!current) throw new NotFoundError("Document not found", "DOCUMENT_NOT_FOUND");
    if (current.revision !== expectedRevision) {
      throw new ConflictError("This document changed since you opened it. Reload before restoring.", "REVISION_CONFLICT", {
        currentRevision: current.revision,
      });
    }

    if (hashSnapshot(current.title, current.content) !== current.lastVersionHash) {
      await this.createVersion(current, userId, "before_restore");
    }

    const restored = await this.updateDocument(workspaceId, documentId, userId, {
      expectedRevision,
      title: version.title || current.title,
      content: version.content as Record<string, unknown>,
      saveKind: "auto",
    });
    await this.createVersion(restored, userId, "restore", `Restored from version ${versionNumber}`);

    await AuditLog.create({
      actorId: userId,
      action: "DOCUMENT_VERSION_RESTORED",
      targetType: "DOCUMENT",
      targetId: documentId,
      workspaceId,
      metadata: { versionNumber, revision: restored.revision },
    });

    return ProjectDocument.findById(documentId).lean();
  }

  /**
   * Snapshot policy: explicit saves always checkpoint; autosaves checkpoint at most once per
   * CHECKPOINT_INTERVAL_MS. Identical content (by hash) is never snapshotted twice in a row.
   */
  private async maybeCheckpoint(doc: IProjectDocument, userId: Id, saveKind: "auto" | "manual") {
    const hash = hashSnapshot(doc.title, doc.content);
    if (hash === doc.lastVersionHash) return;

    const due = !doc.lastVersionAt || Date.now() - doc.lastVersionAt.getTime() >= CHECKPOINT_INTERVAL_MS;
    if (saveKind === "manual" || due) {
      await this.createVersion(doc, userId, saveKind === "manual" ? "manual" : "checkpoint");
    }
  }

  private async createVersion(doc: IProjectDocument, userId: Id, reason: VersionReason, changeSummary?: string) {
    const contentHash = hashSnapshot(doc.title, doc.content);
    const plainText = doc.plainText ?? extractPlainText(doc.content);

    for (let attempt = 0; attempt < 3; attempt++) {
      const last = await DocumentVersion.findOne({ documentId: doc._id }).sort({ versionNumber: -1 }).select("versionNumber").lean();
      const versionNumber = (last?.versionNumber ?? 0) + 1;
      try {
        await DocumentVersion.create({
          documentId: doc._id,
          workspaceId: doc.workspaceId,
          projectId: doc.projectId,
          versionNumber,
          revision: doc.revision,
          title: doc.title,
          content: doc.content,
          preview: buildPreview(plainText, 200),
          wordCount: doc.wordCount ?? countWords(plainText),
          contentHash,
          reason,
          changeSummary,
          savedBy: userId,
          createdAt: new Date(),
        });
        // Bookkeeping only: does not change content, so neither `revision` nor `updatedAt` move.
        await ProjectDocument.updateOne(
          { _id: doc._id },
          { $set: { lastVersionAt: new Date(), lastVersionHash: contentHash }, $inc: { versionCount: 1 } },
          { timestamps: false }
        );
        doc.lastVersionHash = contentHash;
        doc.lastVersionAt = new Date();
        return versionNumber;
      } catch (err) {
        // Two snapshots raced for the same number; take the next one.
        if ((err as { code?: number }).code === 11000) continue;
        throw err;
      }
    }
    throw new ConflictError("Could not allocate a version number", "VERSION_CONFLICT");
  }

  private async assertExists(workspaceId: Id, documentId: Id) {
    const exists = await ProjectDocument.exists({ _id: documentId, workspaceId });
    if (!exists) throw new NotFoundError("Document not found", "DOCUMENT_NOT_FOUND");
  }
}

export const documentService = new DocumentService();
