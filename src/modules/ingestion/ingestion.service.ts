import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { File, IFile } from "@/infrastructure/database/models/File";
import { DocumentChunk } from "@/infrastructure/database/models/DocumentChunk";
import { KnowledgeItem } from "@/infrastructure/database/models/KnowledgeItem";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { Project } from "@/infrastructure/database/models/Project";
import { StorageProvider, cloudinaryStorage } from "@/infrastructure/storage/cloudinary";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/config/env";
import { logger } from "@/lib/logger";
import { FILE_TYPES, matchesSignature } from "@/modules/ingestion/file-types";
import { ExtractionError, ExtractorRegistry, extractorRegistry } from "@/modules/ingestion/extractors";
import { chunkSegments } from "@/modules/ingestion/chunker";
import { KnowledgeExtractor, knowledgeExtractor } from "@/modules/ingestion/knowledge-extractor";

type Id = mongoose.Types.ObjectId;

export const INGESTION_LEASE_MS = 120_000;
/** Work stops early enough to save results within one 60-second serverless invocation. */
export const INGESTION_BUDGET_MS = 45_000;
export const MAX_AUTO_INGESTION_ATTEMPTS = 3;

export type IngestionOutcome =
  | { status: "completed"; chunks: number; knowledge: number; knowledgeStatus: string }
  | { status: "no_text" | "duplicate" | "not_applicable" | "busy" | "skipped" }
  | { status: "failed"; code: string; message: string };

class IngestionFailure extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
  }
}

/**
 * Pipeline for one uploaded file: download (bounded) → checksum + duplicate check → verify the
 * bytes match the extension → extract located text → save chunks → AI knowledge extraction →
 * save knowledge → mark completed. A lease prevents two runs at once; every step replaces the
 * file's previous chunks/knowledge, so retries never duplicate records.
 */
export class IngestionService {
  constructor(
    private readonly storage: StorageProvider = cloudinaryStorage,
    private readonly extractors: ExtractorRegistry = extractorRegistry,
    private readonly knowledge: KnowledgeExtractor = knowledgeExtractor
  ) {}

  private async claim(fileId: Id, workspaceId?: Id): Promise<IFile | null> {
    const now = new Date();
    const filter: Record<string, unknown> = {
      _id: fileId,
      ...(workspaceId ? { workspaceId } : {}),
      lifecycle: "active",
      status: "ready",
      $or: [{ "ingestion.status": { $in: ["queued", "failed"] } }, { "ingestion.status": "processing", "ingestion.leaseUntil": { $lt: now } }],
    };
    return File.findOneAndUpdate<IFile>(
      filter,
      {
        $set: { "ingestion.status": "processing", "ingestion.leaseUntil": new Date(now.getTime() + INGESTION_LEASE_MS), "ingestion.startedAt": now },
        $inc: { "ingestion.attempts": 1 },
        $unset: { "ingestion.error": 1, "ingestion.errorCode": 1 },
      },
      { returnDocument: "after" }
    );
  }

  /** Processes the file if it is waiting (or its previous attempt failed / expired). */
  async process(fileId: Id, workspaceId?: Id): Promise<IngestionOutcome> {
    const file = await this.claim(fileId, workspaceId);
    if (!file) {
      const current = await File.findOne({ _id: fileId, ...(workspaceId ? { workspaceId } : {}) }).select("ingestion lifecycle").lean();
      if (!current || current.lifecycle !== "active") return { status: "skipped" };
      const s = current.ingestion?.status;
      if (s === "processing") return { status: "busy" };
      if (s === "no_text" || s === "duplicate" || s === "not_applicable") return { status: s };
      return { status: "skipped" };
    }

    const deadline = Date.now() + INGESTION_BUDGET_MS;
    try {
      return await this.run(file, deadline);
    } catch (err) {
      const known = err instanceof IngestionFailure || err instanceof ExtractionError || err instanceof AppError;
      const code = known ? (err as { code: string }).code : "INGESTION_FAILED";
      const message = known ? (err as Error).message : "Processing failed unexpectedly. You can retry.";
      if (!known) logger.error("Document ingestion failed", { fileId: file._id.toString() }, err);
      await File.updateOne(
        { _id: file._id },
        { $set: { "ingestion.status": "failed", "ingestion.error": message.slice(0, 300), "ingestion.errorCode": code }, $unset: { "ingestion.leaseUntil": 1 } }
      );
      return { status: "failed", code, message };
    }
  }

  private async finish(file: IFile, set: Record<string, unknown>) {
    await File.updateOne({ _id: file._id, lifecycle: "active" }, { $set: { ...set, "ingestion.completedAt": new Date() }, $unset: { "ingestion.leaseUntil": 1 } });
  }

  private async run(file: IFile, deadline: number): Promise<IngestionOutcome> {
    const type = FILE_TYPES[file.extension];
    if (!type) throw new IngestionFailure("Unsupported file type.", "UNSUPPORTED_TYPE");

    const buffer = await this.download(file);
    const checksum = crypto.createHash("sha256").update(buffer).digest("hex");
    await File.updateOne({ _id: file._id }, { $set: { checksum } });

    if (!matchesSignature(type.kind, buffer)) {
      throw new IngestionFailure(`The file's contents do not match its .${file.extension} extension.`, "SIGNATURE_MISMATCH");
    }

    const duplicate = await File.exists({
      _id: { $ne: file._id },
      workspaceId: file.workspaceId,
      projectId: file.projectId,
      checksum,
      lifecycle: "active",
      "ingestion.status": { $in: ["completed", "processing", "no_text", "not_applicable"] },
    });
    if (duplicate) {
      await this.finish(file, { "ingestion.status": "duplicate", "ingestion.error": "An identical file already exists in this project." });
      return { status: "duplicate" };
    }

    if (!type.extractable) {
      await this.finish(file, { "ingestion.status": "not_applicable" });
      return { status: "not_applicable" };
    }

    const extractor = this.extractors.get(type.kind);
    if (!extractor) throw new IngestionFailure("No text extractor is available for this format.", "UNSUPPORTED_TYPE");
    const extraction = await extractor.extract(buffer);
    const { chunks, truncated, charCount } = chunkSegments(extraction.segments);

    // A scanned PDF often still yields a few stray characters (page numbers); other formats count any text.
    if (chunks.length === 0 || (type.kind === "pdf" && charCount < 20)) {
      await this.replaceDerivedRecords(file, [], []);
      await this.finish(file, {
        "ingestion.status": "no_text",
        "ingestion.pageCount": extraction.pageCount,
        "ingestion.error":
          type.kind === "pdf"
            ? "This PDF has no machine-readable text (it is probably scanned images). It is stored, but cannot be searched."
            : "The file contains no readable text.",
      });
      return { status: "no_text" };
    }

    // Knowledge extraction needs a Groq key; without one the text is still searchable.
    const hasKey = await GroqCredential.exists({ userId: file.ownerId, isActive: true });
    let knowledgeStatus: "completed" | "failed" | "skipped" = "skipped";
    let items: Awaited<ReturnType<KnowledgeExtractor["extract"]>>["items"] = [];
    let model: string | undefined;
    let knowledgeError: string | undefined;
    if (hasKey) {
      try {
        const project = await Project.findById(file.projectId).select("name").lean();
        const result = await this.knowledge.extract(file.ownerId, { projectName: project?.name ?? "", filename: file.originalFilename, chunks, deadline });
        items = result.items;
        model = result.model;
        knowledgeStatus = "completed";
        if (result.partial) knowledgeError = "Knowledge was extracted from the first part of the document only (size/time limit).";
      } catch (err) {
        knowledgeStatus = "failed";
        knowledgeError = err instanceof AppError ? err.message : "AI knowledge extraction failed.";
        if (!(err instanceof AppError)) logger.error("Knowledge extraction failed", { fileId: file._id.toString() }, err);
      }
    }

    await this.replaceDerivedRecords(file, chunks, items, model);

    // A deletion may have started while we were working: never leave records for a deleted file.
    const still = await File.findOne({ _id: file._id }).select("lifecycle").lean();
    if (still?.lifecycle !== "active") {
      await this.removeDerivedRecords(file._id);
      return { status: "skipped" };
    }

    await this.finish(file, {
      "ingestion.status": "completed",
      "ingestion.knowledgeStatus": knowledgeStatus,
      "ingestion.pageCount": extraction.pageCount,
      "ingestion.chunkCount": chunks.length,
      "ingestion.knowledgeCount": items.length,
      "ingestion.charCount": charCount,
      "ingestion.truncated": truncated,
      "ingestion.model": model,
      ...(knowledgeError ? { "ingestion.error": knowledgeError } : {}),
    });
    return { status: "completed", chunks: chunks.length, knowledge: items.length, knowledgeStatus };
  }

  private async download(file: IFile): Promise<Buffer> {
    try {
      return await this.storage.fetchAsset({
        publicId: file.publicId,
        resourceType: file.resourceType,
        format: file.resourceType === "raw" ? undefined : file.format,
        maxBytes: env.fileMaxBytes,
      });
    } catch (err) {
      throw new IngestionFailure(`Could not download the stored file: ${(err as Error).message}`, "DOWNLOAD_FAILED");
    }
  }

  /** Replaces all chunks/knowledge owned by this file (idempotent across retries). */
  private async replaceDerivedRecords(
    file: IFile,
    chunks: ReturnType<typeof chunkSegments>["chunks"],
    items: Awaited<ReturnType<KnowledgeExtractor["extract"]>>["items"],
    model?: string
  ) {
    await this.removeDerivedRecords(file._id);
    const scope = { workspaceId: file.workspaceId, projectId: file.projectId, fileId: file._id };
    if (chunks.length) await DocumentChunk.insertMany(chunks.map((c) => ({ ...scope, ordinal: c.ordinal, text: c.text, location: c.location })), { ordered: false });
    if (items.length) await KnowledgeItem.insertMany(items.map((k) => ({ ...scope, ...k, aiModel: model })), { ordered: false });
  }

  async removeDerivedRecords(fileId: Id) {
    await Promise.all([DocumentChunk.deleteMany({ fileId }), KnowledgeItem.deleteMany({ fileId })]);
  }

  /** Maintenance sweep: queued files, failed files under the retry limit, expired leases. */
  async sweep(limit = 3): Promise<{ attempted: number; completed: number }> {
    const now = new Date();
    const files = await File.find({
      lifecycle: "active",
      status: "ready",
      $or: [
        { "ingestion.status": "queued" },
        { "ingestion.status": "failed", "ingestion.attempts": { $lt: MAX_AUTO_INGESTION_ATTEMPTS } },
        { "ingestion.status": "processing", "ingestion.leaseUntil": { $lt: now } },
      ],
      updatedAt: { $lt: new Date(now.getTime() - 30_000) },
    })
      .select("_id")
      .sort({ updatedAt: 1 })
      .limit(limit)
      .lean();
    let completed = 0;
    for (const f of files) if ((await this.process(f._id)).status === "completed") completed++;
    return { attempted: files.length, completed };
  }
}

export const ingestionService = new IngestionService();
