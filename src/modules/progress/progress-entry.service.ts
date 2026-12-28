import "server-only";
import mongoose from "mongoose";
import { ProgressEntry, IProgressEntry, buildProgressSearchText } from "@/infrastructure/database/models/ProgressEntry";
import { ProgressEntryVersion } from "@/infrastructure/database/models/ProgressEntryVersion";
import { Project } from "@/infrastructure/database/models/Project";
import { User } from "@/infrastructure/database/models/User";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { AccessScope, assertCanModify } from "@/lib/security/access-scope";
import { localDateString, zonedDateTimeToUtc } from "@/lib/time/timezone";
import { containsRegex, toObjectId } from "@/lib/validation";
import { logger } from "@/lib/logger";
import type { CreateEntryInput, ListEntriesInput, SameDayLookupInput, UpdateEntryInput } from "@/modules/progress/progress-entry.schemas";
import { mergeNotes } from "@/modules/progress/progress-merge";
import { firstPersonInsights } from "@/lib/text/first-person";

type Id = mongoose.Types.ObjectId;

/** Public shape of an entry (internal lease/search fields omitted). */
export function toEntryView(e: Pick<IProgressEntry, "_id" | "projectId" | "createdBy" | "originalInput" | "workDate" | "timezone" | "occurredAt" | "tags" | "insights" | "enrichment" | "revision" | "createdAt" | "updatedAt"> & { moduleName?: string }, projectName?: string, authorName?: string) {
  return {
    id: e._id.toString(),
    projectId: e.projectId.toString(),
    projectName,
    createdBy: e.createdBy.toString(),
    authorName,
    originalInput: e.originalInput,
    workDate: e.workDate,
    timezone: e.timezone,
    occurredAt: e.occurredAt,
    tags: e.tags ?? [],
    moduleName: e.moduleName ?? null,
    // Shown in the first person, including entries structured before that rule existed.
    insights: e.insights ? firstPersonInsights(e.insights) : null,
    enrichment: {
      status: e.enrichment?.status ?? "pending",
      attempts: e.enrichment?.attempts ?? 0,
      error: e.enrichment?.error,
      errorCode: e.enrichment?.errorCode,
      model: e.enrichment?.model,
      completedAt: e.enrichment?.completedAt,
      /** True when the insights were generated from an older revision of the text. */
      stale: !!e.insights && e.enrichment?.sourceRevision !== undefined && e.enrichment.sourceRevision !== e.revision,
    },
    revision: e.revision,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

export type EntryView = ReturnType<typeof toEntryView>;

/** What happened to a note saved for a day that already had an entry. */
export interface SameDayOutcome {
  action: "merged" | "replaced" | "unchanged";
  /** Statements of the new note added to the existing entry. */
  added: number;
  /** Statements of the new note the existing entry already contained. */
  duplicates: number;
}

export interface CreateEntryResult {
  entry: IProgressEntry;
  replayed: boolean;
  /** Set when the note went into an existing entry for the same day instead of a new one. */
  sameDay?: SameDayOutcome;
  /** False when nothing needs (re-)enrichment. */
  textChanged: boolean;
}

/**
 * Daily progress entries. The original input is stored first and never replaced by AI output;
 * edits keep the previous text as a version; every query is scoped to the caller's workspace.
 */
export class ProgressEntryService {
  private async userTimeZone(userId: Id): Promise<string> {
    return (await User.findById(userId).select("timezone").lean())?.timezone || "UTC";
  }

  private async assertProject(scope: AccessScope, projectId: Id) {
    const project = await Project.findOne({ _id: projectId, workspaceId: scope.workspaceId }).select("name modules").lean();
    if (!project) throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    return project;
  }

  /** A module name must be one of the project's modules (matched case-insensitively, stored as defined). */
  private resolveModule(project: { modules?: Array<{ name: string }> }, moduleName: string | undefined): string | undefined {
    if (!moduleName) return undefined;
    const match = (project.modules ?? []).find((m) => m.name.toLowerCase() === moduleName.toLowerCase());
    if (!match) throw new ValidationError(`"${moduleName}" is not a module of this project`, { moduleName: ["Unknown module"] });
    return match.name;
  }

  /** The author's latest entry for a project, module and day (the one a new note merges into). */
  private async findSameDay(scope: AccessScope, projectId: Id, workDate: string, moduleName: string | undefined) {
    return ProgressEntry.findOne({ workspaceId: scope.workspaceId, createdBy: scope.userId, projectId, workDate, moduleName: moduleName ?? null }).sort({ createdAt: -1, _id: -1 });
  }

  /** The caller's existing entry for a day, so the UI can say a new note will be merged into it. */
  async sameDay(scope: AccessScope, input: SameDayLookupInput): Promise<EntryView | null> {
    const projectId = toObjectId(input.projectId, "project identifier");
    const project = await this.assertProject(scope, projectId);
    const entry = await this.findSameDay(scope, projectId, input.workDate, input.moduleName ? this.resolveModule(project, input.moduleName) : undefined);
    return entry ? toEntryView(entry, project.name) : null;
  }

  /**
   * Saves a new entry. Retrying with the same `idempotencyKey` returns the existing entry
   * instead of creating a duplicate (double-clicks, network retries).
   */
  async create(scope: AccessScope, input: CreateEntryInput): Promise<CreateEntryResult> {
    if (input.idempotencyKey) {
      const existing = await this.findByIdempotencyKey(scope, input.idempotencyKey);
      if (existing) return { entry: existing, replayed: true, textChanged: false };
    }

    const projectId = toObjectId(input.projectId, "project identifier");
    const project = await this.assertProject(scope, projectId);
    const moduleName = this.resolveModule(project, input.moduleName);
    const timezone = await this.userTimeZone(scope.userId);
    const now = new Date();
    const today = localDateString(now, timezone);
    const workDate = input.workDate ?? today;
    if (workDate > today) throw new ValidationError("The work date cannot be in the future");

    if (input.sameDay !== "separate") {
      const existing = await this.findSameDay(scope, projectId, workDate, moduleName);
      if (existing) return this.intoExisting(scope, existing, input);
    }

    const entry = new ProgressEntry({
      workspaceId: scope.workspaceId,
      projectId,
      createdBy: scope.userId,
      updatedBy: scope.userId,
      originalInput: input.originalInput,
      workDate,
      timezone,
      // Today: the actual save time. Earlier day: noon local time on that day (no exact time is known).
      occurredAt: workDate === today ? now : zonedDateTimeToUtc(workDate, "12:00", timezone),
      tags: input.tags,
      moduleName,
      idempotencyKey: input.idempotencyKey,
      enrichment: { status: input.enrich ? "pending" : "skipped", attempts: 0 },
      revision: 1,
    });

    try {
      await entry.save();
    } catch (err) {
      if ((err as { code?: number }).code === 11000 && input.idempotencyKey) {
        const existing = await this.findByIdempotencyKey(scope, input.idempotencyKey);
        if (existing) return { entry: existing, replayed: true, textChanged: false };
      }
      throw err;
    }

    await AuditLog.create({ actorId: scope.userId, action: "PROGRESS_ENTRY_CREATED", targetType: "PROGRESS_ENTRY", targetId: entry._id, workspaceId: scope.workspaceId });
    return { entry, replayed: false, textChanged: true };
  }

  /**
   * Puts a second note for the same day into the existing entry: `merge` appends only the
   * statements it does not already contain; `replace` swaps the text. Either way the previous
   * text is kept as a version, and a retry of the same note changes nothing.
   */
  private async intoExisting(scope: AccessScope, existing: IProgressEntry, input: CreateEntryInput): Promise<CreateEntryResult> {
    const merge = input.sameDay === "replace" ? { text: input.originalInput, added: [input.originalInput], duplicates: 0 } : mergeNotes(existing.originalInput, input.originalInput);
    const tags = Array.from(new Set([...existing.tags, ...input.tags]));
    const tagsChanged = tags.length !== existing.tags.length;
    if (merge.text.trim() === existing.originalInput.trim() && !tagsChanged) {
      return { entry: existing, replayed: false, textChanged: false, sameDay: { action: "unchanged", added: 0, duplicates: merge.duplicates } };
    }
    const { entry, textChanged } = await this.update(scope, existing._id, {
      ...(merge.text.trim() !== existing.originalInput.trim() ? { originalInput: merge.text.slice(0, 20_000) } : {}),
      ...(tagsChanged ? { tags } : {}),
      expectedRevision: existing.revision,
    });
    await AuditLog.create({
      actorId: scope.userId,
      action: input.sameDay === "replace" ? "PROGRESS_ENTRY_REPLACED" : "PROGRESS_ENTRY_MERGED",
      targetType: "PROGRESS_ENTRY",
      targetId: entry._id,
      workspaceId: scope.workspaceId,
      metadata: { added: merge.added.length, duplicates: merge.duplicates },
    });
    return {
      entry,
      replayed: false,
      textChanged,
      sameDay: { action: textChanged ? (input.sameDay === "replace" ? "replaced" : "merged") : "unchanged", added: textChanged ? merge.added.length : 0, duplicates: merge.duplicates },
    };
  }

  private async findByIdempotencyKey(scope: AccessScope, key: string) {
    return ProgressEntry.findOne({ createdBy: scope.userId, idempotencyKey: key, workspaceId: scope.workspaceId });
  }

  async get(scope: AccessScope, entryId: Id): Promise<IProgressEntry> {
    const entry = await ProgressEntry.findOne({ _id: entryId, workspaceId: scope.workspaceId });
    if (!entry) throw new NotFoundError("Entry not found", "PROGRESS_ENTRY_NOT_FOUND");
    return entry;
  }

  async getView(scope: AccessScope, entryId: Id): Promise<EntryView> {
    const entry = await this.get(scope, entryId);
    const [project, author] = await Promise.all([
      Project.findById(entry.projectId).select("name").lean(),
      User.findById(entry.createdBy).select("name").lean(),
    ]);
    return toEntryView(entry, project?.name, author?.name);
  }

  /**
   * Updates the user-authored fields. The previous content is snapshotted first; a stale
   * `expectedRevision` is rejected with 409 so concurrent edits never overwrite each other.
   * Returns whether the text changed (the caller re-enriches in that case).
   */
  async update(scope: AccessScope, entryId: Id, input: UpdateEntryInput): Promise<{ entry: IProgressEntry; textChanged: boolean }> {
    const current = await this.get(scope, entryId);
    assertCanModify(scope, current.createdBy, "this entry");
    if (current.revision !== input.expectedRevision) {
      throw new ConflictError("This entry was changed elsewhere. Reload it and apply your edit again.", "REVISION_CONFLICT", { currentRevision: current.revision });
    }

    const textChanged = input.originalInput !== undefined && input.originalInput !== current.originalInput;
    const set: Record<string, unknown> = { updatedBy: scope.userId };
    if (input.originalInput !== undefined) set.originalInput = input.originalInput;
    if (input.tags !== undefined) set.tags = Array.from(new Set(input.tags.map((t) => t.toLowerCase())));
    if (input.workDate !== undefined) {
      if (input.workDate > localDateString(new Date(), current.timezone)) throw new ValidationError("The work date cannot be in the future");
      set.workDate = input.workDate;
      if (input.workDate !== current.workDate) set.occurredAt = zonedDateTimeToUtc(input.workDate, "12:00", current.timezone);
    }
    if (input.projectId !== undefined || input.moduleName !== undefined) {
      const projectId = input.projectId !== undefined ? toObjectId(input.projectId, "project identifier") : current.projectId;
      const project = await this.assertProject(scope, projectId);
      if (input.projectId !== undefined) set.projectId = projectId;
      const keepsModule = (project.modules ?? []).some((m) => m.name.toLowerCase() === current.moduleName?.toLowerCase());
      if (input.moduleName !== undefined) set.moduleName = this.resolveModule(project, input.moduleName) ?? null;
      // Moving to another project drops a module that project does not have.
      else if (current.moduleName && !keepsModule) set.moduleName = null;
    }
    if (textChanged) set["enrichment.status"] = current.enrichment.status === "skipped" ? "skipped" : "pending";
    set.searchText = buildProgressSearchText({
      originalInput: (set.originalInput as string | undefined) ?? current.originalInput,
      tags: (set.tags as string[] | undefined) ?? current.tags,
      insights: current.insights,
      moduleName: set.moduleName !== undefined ? ((set.moduleName as string | null) ?? undefined) : current.moduleName,
    });

    // The snapshot's unique (entryId, revision) index also serializes concurrent edits:
    // only one writer can snapshot a given revision; the other gets a conflict.
    try {
      await ProgressEntryVersion.create({
        entryId: current._id,
        workspaceId: scope.workspaceId,
        revision: current.revision,
        originalInput: current.originalInput,
        workDate: current.workDate,
        tags: current.tags,
        summary: current.insights?.summary,
        editedBy: scope.userId,
      });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        throw new ConflictError("This entry was changed elsewhere. Reload it and apply your edit again.", "REVISION_CONFLICT");
      }
      throw err;
    }

    const updated = await ProgressEntry.findOneAndUpdate(
      { _id: current._id, workspaceId: scope.workspaceId, revision: input.expectedRevision },
      { $set: set, $inc: { revision: 1 } },
      { returnDocument: "after" }
    );
    if (!updated) {
      throw new ConflictError("This entry was changed elsewhere. Reload it and apply your edit again.", "REVISION_CONFLICT");
    }
    return { entry: updated, textChanged };
  }

  async delete(scope: AccessScope, entryId: Id) {
    const entry = await this.get(scope, entryId);
    assertCanModify(scope, entry.createdBy, "this entry");
    await ProgressEntry.deleteOne({ _id: entry._id, workspaceId: scope.workspaceId });
    await ProgressEntryVersion.deleteMany({ entryId: entry._id, workspaceId: scope.workspaceId });
    await AuditLog.create({ actorId: scope.userId, action: "PROGRESS_ENTRY_DELETED", targetType: "PROGRESS_ENTRY", targetId: entry._id, workspaceId: scope.workspaceId });
    return { deleted: true };
  }

  async versions(scope: AccessScope, entryId: Id) {
    const entry = await this.get(scope, entryId);
    const rows = await ProgressEntryVersion.find({ entryId: entry._id, workspaceId: scope.workspaceId }).sort({ revision: -1 }).limit(100).lean();
    return rows.map((v) => ({ revision: v.revision, originalInput: v.originalInput, workDate: v.workDate, tags: v.tags, summary: v.summary, editedBy: v.editedBy.toString(), createdAt: v.createdAt }));
  }

  /** Timeline: newest work date first, stable within a day; text search uses the MongoDB text index. */
  async list(scope: AccessScope, input: ListEntriesInput) {
    const query: Record<string, unknown> = { workspaceId: scope.workspaceId };
    if (input.projectId) query.projectId = toObjectId(input.projectId, "project identifier");
    if (input.from || input.to) query.workDate = { ...(input.from ? { $gte: input.from } : {}), ...(input.to ? { $lte: input.to } : {}) };
    if (input.enrichment) query["enrichment.status"] = input.enrichment;
    if (input.tag) query.tags = input.tag.toLowerCase();
    if (input.moduleName) query.moduleName = input.moduleName;
    const run = (q: Record<string, unknown>) =>
      Promise.all([
        ProgressEntry.find(q)
          .select("-searchText -idempotencyKey")
          .sort({ workDate: -1, createdAt: -1, _id: -1 })
          .skip((input.page - 1) * input.limit)
          .limit(input.limit)
          .lean(),
        ProgressEntry.countDocuments(q),
      ]);

    let rows: Awaited<ReturnType<typeof run>>[0];
    let total: number;
    try {
      [rows, total] = await run(input.q ? { ...query, $text: { $search: input.q } } : query);
    } catch (err) {
      // Text index not built yet (`npm run db:ensure-indexes`): fall back to a bounded regex search.
      if (!input.q || (err as { code?: number }).code !== 27) throw err;
      logger.warn("Text index missing for progress entries; using regex search. Run `npm run db:ensure-indexes`.");
      [rows, total] = await run({ ...query, searchText: containsRegex(input.q) });
    }

    const names = await this.projectNames(scope, rows.map((r) => r.projectId));
    return {
      data: rows.map((r) => toEntryView(r, names.get(r.projectId.toString()))),
      pagination: { total, page: input.page, limit: input.limit, totalPages: Math.max(1, Math.ceil(total / input.limit)) },
    };
  }

  async projectNames(scope: AccessScope, ids: Id[]): Promise<Map<string, string>> {
    const unique = Array.from(new Set(ids.map(String))).map((id) => new mongoose.Types.ObjectId(id));
    if (unique.length === 0) return new Map();
    const projects = await Project.find({ _id: { $in: unique }, workspaceId: scope.workspaceId }).select("name").lean();
    return new Map(projects.map((p) => [p._id.toString(), p.name]));
  }
}

export const progressEntryService = new ProgressEntryService();
