import "server-only";
import mongoose from "mongoose";
import { ProgressEntry, IProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { KnowledgeItem, KnowledgeType } from "@/infrastructure/database/models/KnowledgeItem";
import { DocumentChunk } from "@/infrastructure/database/models/DocumentChunk";
import { File } from "@/infrastructure/database/models/File";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { Project } from "@/infrastructure/database/models/Project";
import { logger } from "@/lib/logger";
import { containsRegex } from "@/lib/validation";
import { splitSections } from "@/lib/documents/tiptap";
import { SourceRegistry } from "@/modules/assistant/source-registry";
import { topicTerms } from "@/modules/assistant/query-understanding";
import { dateRangeBounds } from "@/lib/time/timezone";

type Id = mongoose.Types.ObjectId;

/** Projects the current question may read. Built on the server from the session, never from model output. */
export interface RetrievalScope {
  workspaceId: Id;
  userId: Id;
  projects: Array<{ id: Id; name: string }>;
  today: string;
  timeZone: string;
}

export interface DateRange {
  from?: string;
  to?: string;
}

const EXCERPT = 360;

export function clip(text: string, max = EXCERPT): string {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const STOPWORDS = new Set(
  "a an the and or of to in on for with what when where who which how did do does is are was were i me my we our you your it this that these those have has had about from by at as be been tell show list give please ever any all maine maina mein kia kiya ka ki ke ko ne se sa hai tha thi aur ya yeh ye wo kya kab kahan".split(" ")
);

/** Keyword fallback for free text (used when the text index is unavailable). */
export function keywordTerms(query: string): string[] {
  return Array.from(new Set(query.toLowerCase().match(/[\p{L}\p{N}_.-]{3,}/gu) ?? []))
    .filter((w) => !STOPWORDS.has(w))
    .slice(0, 8);
}

/** Uses the text index; falls back to bounded regex search if the index does not exist yet. */
async function withTextFallback<T>(text: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  try {
    return await text();
  } catch (err) {
    if ((err as { code?: number }).code === 27) {
      logger.warn("Text index missing; using regex search. Run `npm run db:ensure-indexes`.");
      return fallback();
    }
    throw err;
  }
}

function regexOr(query: string, fields: string[]) {
  const terms = keywordTerms(query);
  return (terms.length ? terms : [query]).slice(0, 6).flatMap((t) => fields.map((f) => ({ [f]: containsRegex(t, 60) })));
}

function dateFilter(range: DateRange) {
  return range.from || range.to ? { workDate: { ...(range.from ? { $gte: range.from } : {}), ...(range.to ? { $lte: range.to } : {}) } } : {};
}

type EntryLean = Pick<IProgressEntry, "_id" | "projectId" | "workDate" | "originalInput" | "insights" | "enrichment" | "tags" | "createdAt">;

/**
 * Retrieval over the user's records with MongoDB text indexes and exact filters (no
 * embeddings). Every query is bounded by workspace AND the scope's project ids, results are
 * limited, and each returned record is registered for citation.
 */
export class RecordsSearchService {
  constructor(private readonly scope: RetrievalScope, private readonly sources: SourceRegistry) {}

  private get projectIds(): Id[] {
    return this.scope.projects.map((p) => p.id);
  }

  private projectName(id: Id): string {
    return this.scope.projects.find((p) => p.id.equals(id))?.name ?? "";
  }

  /** Narrows to one project of the scope, or the whole scope. */
  private base(projectId?: Id) {
    return { workspaceId: this.scope.workspaceId, projectId: projectId ? projectId : { $in: this.projectIds } };
  }

  private entryResult(e: EntryLean) {
    const projectName = this.projectName(e.projectId);
    const summary = e.insights?.summary || clip(e.originalInput, 200);
    const ref = this.sources.register(`entry:${e._id}`, {
      kind: "progress",
      title: `Daily progress — ${e.workDate}`,
      projectId: e.projectId,
      projectName,
      date: e.workDate,
      timestamp: e.createdAt,
      recordId: e._id.toString(),
      href: `/progress/${e._id}`,
      excerpt: clip(summary, 240),
    });
    const i = e.insights;
    return {
      ref,
      source: "daily progress entry",
      project: projectName,
      workDate: e.workDate,
      originalNote: clip(e.originalInput, 900),
      aiSummary: i?.summary ?? null,
      aiEnriched: e.enrichment?.status === "completed",
      workItems: i?.workItems?.slice(0, 12) ?? [],
      modules: i?.modulesAffected ?? [],
      apis: i?.apisAffected ?? [],
      technologies: i?.technologies ?? [],
      databaseChanges: i?.databaseChanges ?? [],
      decisions: i?.decisions ?? [],
      bugsFixed: i?.bugsFixed ?? [],
      blockers: i?.blockers ?? [],
      pendingWork: [...(i?.pendingWork ?? []), ...(i?.followUps ?? [])],
      tags: e.tags ?? [],
    };
  }

  /**
   * Keyword search over entries. Generic words ("work", "week", "progress") are never used as
   * keywords. Unless `strict`, a period with no keyword match returns the period's entries and
   * says so, so a poor keyword cannot make recorded work look missing.
   */
  async searchActivity(params: { query?: string; projectId?: Id; range: DateRange; limit: number; page: number; strict?: boolean }) {
    const filter = { ...this.base(params.projectId), ...dateFilter(params.range) };
    const skip = (params.page - 1) * params.limit;
    const query = topicTerms(params.query ?? "").join(" ");
    let rows: EntryLean[] = query
      ? await withTextFallback(
          () =>
            ProgressEntry.find({ ...filter, $text: { $search: query } }, { score: { $meta: "textScore" } })
              .sort({ score: { $meta: "textScore" }, workDate: -1 })
              .skip(skip)
              .limit(params.limit)
              .lean(),
          () => ProgressEntry.find({ ...filter, $or: regexOr(query, ["searchText"]) }).sort({ workDate: -1 }).skip(skip).limit(params.limit).lean()
        )
      : await ProgressEntry.find(filter).sort({ workDate: -1, createdAt: -1 }).skip(skip).limit(params.limit).lean();
    let keywordMatched = true;
    if (query && rows.length === 0 && !params.strict && params.page === 1 && (params.range.from || params.range.to)) {
      rows = await ProgressEntry.find(filter).sort({ workDate: -1, createdAt: -1 }).limit(params.limit).lean();
      keywordMatched = rows.length === 0;
    }
    rows.sort((a, b) => (a.workDate < b.workDate ? -1 : a.workDate > b.workDate ? 1 : 0));
    return {
      results: rows.map((r) => this.entryResult(r)),
      returned: rows.length,
      ...(keywordMatched ? {} : { note: "No entry matched the keywords. These are the entries of the requested period." }),
    };
  }

  /** The newest recorded work date in scope, or null when there are no entries. */
  async latestWorkDate(projectId?: Id): Promise<string | null> {
    const latest = await ProgressEntry.findOne(this.base(projectId)).sort({ workDate: -1 }).select("workDate").lean();
    return latest?.workDate ?? null;
  }

  /** Notes edited and files uploaded in the period (context, not proof that work was done). */
  async changesInRange(params: { projectId?: Id; range: { from: string; to: string } }) {
    const { start, end } = dateRangeBounds(params.range.from, params.range.to, this.scope.timeZone);
    const window = { $gte: start, $lt: end };
    const [files, notes] = await Promise.all([
      File.find({ ...this.base(params.projectId), lifecycle: "active", createdAt: window }).select("originalFilename projectId createdAt").sort({ createdAt: -1 }).limit(8).lean(),
      ProjectDocument.find({ ...this.base(params.projectId), status: { $ne: "archived" }, updatedAt: window }).select("title projectId updatedAt").sort({ updatedAt: -1 }).limit(8).lean(),
    ]);
    const item = (kind: "file" | "note", id: Id, projectId: Id, title: string, at: Date) => ({
      ref: this.sources.register(`${kind}:${id}`, {
        kind,
        title,
        projectId,
        projectName: this.projectName(projectId),
        timestamp: at,
        recordId: id.toString(),
        href: kind === "file" ? `/documents?file=${id}` : `/notes/${id}`,
        excerpt: kind === "file" ? "Uploaded in this period" : "Edited in this period",
      }),
      change: kind === "file" ? "file uploaded" : "note edited",
      project: this.projectName(projectId),
      title,
    });
    return [...files.map((f) => item("file", f._id, f.projectId, f.originalFilename, f.createdAt)), ...notes.map((n) => item("note", n._id, n.projectId, n.title, n.updatedAt))];
  }

  async timeline(params: { projectId?: Id; range: DateRange; limit: number; order: "asc" | "desc" }) {
    const filter = { ...this.base(params.projectId), ...dateFilter(params.range) };
    const dir = params.order === "asc" ? 1 : -1;
    const [rows, total] = await Promise.all([
      ProgressEntry.find(filter).sort({ workDate: dir, createdAt: dir }).limit(params.limit).lean(),
      ProgressEntry.countDocuments(filter),
    ]);
    return { results: rows.map((r) => this.entryResult(r)), totalInRange: total, returned: rows.length };
  }

  /** Active (not deleting/deleted) files among `ids`, so deleted sources are never returned. */
  private async activeFiles(ids: Id[]) {
    if (ids.length === 0) return new Map<string, { name: string }>();
    const files = await File.find({ _id: { $in: ids }, workspaceId: this.scope.workspaceId, lifecycle: "active" }).select("originalFilename").lean();
    return new Map(files.map((f) => [f._id.toString(), { name: f.originalFilename }]));
  }

  async searchKnowledge(params: { query: string; projectId?: Id; types?: KnowledgeType[]; limit: number }) {
    const filter = { ...this.base(params.projectId), ...(params.types?.length ? { type: { $in: params.types } } : {}) };
    const [items, chunks] = await Promise.all([
      withTextFallback(
        () => KnowledgeItem.find({ ...filter, $text: { $search: params.query } }, { score: { $meta: "textScore" } }).sort({ score: { $meta: "textScore" } }).limit(params.limit).lean(),
        () => KnowledgeItem.find({ ...filter, $or: regexOr(params.query, ["statement", "excerpt", "topics"]) }).limit(params.limit).lean()
      ),
      params.types?.length
        ? Promise.resolve([])
        : withTextFallback(
            () => DocumentChunk.find({ ...this.base(params.projectId), $text: { $search: params.query } }, { score: { $meta: "textScore" } }).sort({ score: { $meta: "textScore" } }).limit(4).lean(),
            () => DocumentChunk.find({ ...this.base(params.projectId), $or: regexOr(params.query, ["text"]) }).limit(4).lean()
          ),
    ]);
    const files = await this.activeFiles([...items.map((i) => i.fileId), ...chunks.map((c) => c.fileId)]);

    const knowledge = items.flatMap((k) => {
      const file = files.get(k.fileId.toString());
      if (!file) return [];
      const ref = this.sources.register(`knowledge:${k._id}`, {
        kind: "knowledge",
        title: `${file.name} — ${k.location.label}`,
        projectId: k.projectId,
        projectName: this.projectName(k.projectId),
        timestamp: k.createdAt,
        recordId: k._id.toString(),
        fileName: file.name,
        location: k.location.label,
        verification: k.verification,
        href: `/documents?file=${k.fileId}`,
        excerpt: clip(k.excerpt || k.statement, 240),
      });
      return [{ ref, source: "uploaded document (AI-extracted)", project: this.projectName(k.projectId), file: file.name, location: k.location.label, type: k.type, verification: k.verification, confidence: k.confidence, statement: k.statement, excerpt: clip(k.excerpt, 300) }];
    });
    const passages = chunks.flatMap((c) => {
      const file = files.get(c.fileId.toString());
      if (!file) return [];
      const ref = this.sources.register(`chunk:${c._id}`, {
        kind: "document_chunk",
        title: `${file.name} — ${c.location.label}`,
        projectId: c.projectId,
        projectName: this.projectName(c.projectId),
        recordId: c._id.toString(),
        fileName: file.name,
        location: c.location.label,
        href: `/documents?file=${c.fileId}`,
        excerpt: clip(c.text, 240),
      });
      return [{ ref, source: "uploaded document (verbatim text)", project: this.projectName(c.projectId), file: file.name, location: c.location.label, text: clip(c.text, 700) }];
    });
    return { knowledge, passages, returned: knowledge.length + passages.length };
  }

  async searchDocuments(params: { query?: string; projectId?: Id; limit: number }) {
    const q = params.query?.trim();
    const fileFilter: Record<string, unknown> = { ...this.base(params.projectId), lifecycle: "active", status: "ready", ...(q ? { $or: regexOr(q, ["originalFilename"]) } : {}) };
    const noteBase: Record<string, unknown> = { ...this.base(params.projectId), status: { $ne: "archived" } };
    const [files, notes] = await Promise.all([
      File.find(fileFilter).select("originalFilename projectId ingestion createdAt").sort({ createdAt: -1 }).limit(params.limit).lean(),
      q
        ? withTextFallback(
            () => ProjectDocument.find({ ...noteBase, $text: { $search: q } }, { score: { $meta: "textScore" } }).select("projectId title content updatedAt").sort({ score: { $meta: "textScore" } }).limit(4).lean(),
            () => ProjectDocument.find({ ...noteBase, $or: regexOr(q, ["title", "plainText"]) }).select("projectId title content updatedAt").limit(4).lean()
          )
        : ProjectDocument.find(noteBase).select("projectId title content updatedAt").sort({ updatedAt: -1 }).limit(4).lean(),
    ]);
    const terms = q ? keywordTerms(q) : [];
    return {
      files: files.map((f) => ({
        ref: this.sources.register(`file:${f._id}`, {
          kind: "file",
          title: f.originalFilename,
          projectId: f.projectId,
          projectName: this.projectName(f.projectId),
          timestamp: f.createdAt,
          recordId: f._id.toString(),
          fileName: f.originalFilename,
          href: `/documents?file=${f._id}`,
          excerpt: `Uploaded ${f.createdAt.toISOString().slice(0, 10)} · processing: ${f.ingestion?.status ?? "unknown"}`,
        }),
        source: "uploaded file",
        project: this.projectName(f.projectId),
        file: f.originalFilename,
        uploaded: f.createdAt.toISOString().slice(0, 10),
        processing: f.ingestion?.status,
        knowledgeItems: f.ingestion?.knowledgeCount ?? 0,
      })),
      notes: notes.map((n) => {
        const sections = splitSections(n.content);
        const best =
          sections
            .map((s) => ({ ...s, score: terms.reduce((sum, t) => sum + (`${s.heading} ${s.text}`.toLowerCase().split(t).length - 1), 0) }))
            .sort((a, b) => b.score - a.score)[0] ?? { heading: "", text: "" };
        return {
          ref: this.sources.register(`note:${n._id}`, {
            kind: "note",
            title: n.title,
            projectId: n.projectId,
            projectName: this.projectName(n.projectId),
            timestamp: n.updatedAt,
            recordId: n._id.toString(),
            location: best.heading ? `Section: ${best.heading}` : undefined,
            href: `/notes/${n._id}`,
            excerpt: clip(best.text, 240),
          }),
          source: "project note (written in WorkVault)",
          project: this.projectName(n.projectId),
          title: n.title,
          section: best.heading,
          text: clip(best.text, 700),
          lastUpdated: n.updatedAt.toISOString().slice(0, 10),
        };
      }),
    };
  }

  /** Profile + facts aggregated from saved entries (counts, recent work, open items). Nothing is inferred. */
  async projectOverview(projectId?: Id) {
    const ids = projectId ? [projectId] : this.projectIds.slice(0, 5);
    const projects = await Project.find({ _id: { $in: ids }, workspaceId: this.scope.workspaceId })
      .select("name description status technologies repositoryUrl deploymentUrl startDate createdAt")
      .lean();
    return Promise.all(
      projects.map(async (p) => {
        const filter = { workspaceId: this.scope.workspaceId, projectId: p._id };
        const [stats, recent, open] = await Promise.all([
          ProgressEntry.aggregate<{ count: number; first: string; last: string; technologies: string[][]; modules: string[][] }>([
            { $match: filter },
            {
              $group: {
                _id: null,
                count: { $sum: 1 },
                first: { $min: "$workDate" },
                last: { $max: "$workDate" },
                technologies: { $push: "$insights.technologies" },
                modules: { $push: "$insights.modulesAffected" },
              },
            },
          ]),
          ProgressEntry.find(filter).sort({ workDate: -1 }).limit(6).lean(),
          ProgressEntry.find({ ...filter, $or: [{ "insights.pendingWork.0": { $exists: true } }, { "insights.blockers.0": { $exists: true } }, { "insights.workItems.status": "unresolved" }] })
            .sort({ workDate: -1 })
            .limit(6)
            .lean(),
        ]);
        const count = (lists: string[][] | undefined) => {
          const tally = new Map<string, number>();
          for (const list of lists ?? []) for (const v of list ?? []) tally.set(v, (tally.get(v) ?? 0) + 1);
          return Array.from(tally.entries()).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, entries]) => ({ name, entries }));
        };
        const ref = this.sources.register(`project:${p._id}`, {
          kind: "project",
          title: p.name,
          projectId: p._id,
          projectName: p.name,
          recordId: p._id.toString(),
          href: `/projects/${p._id}`,
          excerpt: clip(p.description || "Project profile", 200),
        });
        return {
          ref,
          source: "project profile",
          project: p.name,
          status: p.status,
          description: clip(p.description, 600),
          declaredTechnologies: p.technologies,
          repositoryUrl: p.repositoryUrl,
          deploymentUrl: p.deploymentUrl,
          progressEntries: stats[0]?.count ?? 0,
          firstWorkDate: stats[0]?.first ?? null,
          lastWorkDate: stats[0]?.last ?? null,
          technologiesInEntries: count(stats[0]?.technologies),
          modulesInEntries: count(stats[0]?.modules),
          recentWork: recent.map((e) => this.entryResult(e)),
          openItems: open.map((e) => this.entryResult(e)),
        };
      })
    );
  }
}
