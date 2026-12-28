import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { Project } from "@/infrastructure/database/models/Project";
import { File } from "@/infrastructure/database/models/File";
import { User } from "@/infrastructure/database/models/User";
import { NotFoundError, ValidationError } from "@/lib/errors";
import type { AccessScope } from "@/lib/security/access-scope";
import { dateRangeBounds, localDateString, weekStart } from "@/lib/time/timezone";
import { objectIdSchema, toObjectId } from "@/lib/validation";
import { isoDateSchema } from "@/modules/progress/progress-entry.schemas";
import { Workspace } from "@/infrastructure/database/models/Workspace";
import { firstPersonInsights } from "@/lib/text/first-person";
import { DEFAULT_REPORT_COLUMNS, ReportColumnKey, ReportRowData, normaliseReportColumns } from "@/lib/reports/report-columns";

type Id = mongoose.Types.ObjectId;

export const REPORT_FORMATS = ["docx", "pdf", "csv", "md"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];
export type ReportGrouping = "daily" | "weekly" | "monthly";

export const MAX_REPORT_DAYS = 400;
export const MAX_REPORT_ENTRIES = 3000;

export const reportQuerySchema = z
  .object({
    projectId: objectIdSchema.optional(),
    from: isoDateSchema,
    to: isoDateSchema,
    grouping: z.enum(["daily", "weekly", "monthly"]).default("daily"),
    format: z.enum(REPORT_FORMATS).default("pdf"),
    moduleName: z.string().trim().max(80).optional(),
    orientation: z.enum(["landscape", "portrait"]).default("landscape"),
    /** Shown on the cover page and in the cover letter ("Prepared for"). */
    preparedFor: z.string().trim().max(120).optional(),
    /** Adds a cover letter page addressed to `preparedFor`. */
    coverLetter: z
      .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
      .default(true)
      .transform((v) => v === true || v === "true" || v === "1"),
  })
  .refine((q) => q.from <= q.to, { message: "The start date must be on or before the end date", path: ["from"] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= MAX_REPORT_DAYS, { message: `Reports cover at most ${MAX_REPORT_DAYS} days`, path: ["to"] });

export type ReportQuery = z.infer<typeof reportQuerySchema>;

export type ReportRow = ReportRowData;

export interface ReportGroup {
  key: string;
  label: string;
  rows: ReportRow[];
}

export type ReportOrientation = "landscape" | "portrait";

export interface ReportHighlights {
  itemsDone: number;
  itemsInProgress: number;
  itemsPlanned: number;
  bugsFixed: number;
  features: number;
  modules: Array<{ name: string; entries: number }>;
  topAccomplishments: string[];
  technologies: string[];
}

export interface ReportData {
  title: string;
  projectNames: string[];
  /** Report columns in display order (the project's choice, or the defaults). */
  columns: ReportColumnKey[];
  orientation: ReportOrientation;
  moduleName: string | null;
  preparedBy: { name: string; email: string };
  preparedFor: string | null;
  workspaceName: string;
  coverLetter: boolean;
  highlights: ReportHighlights;
  from: string;
  to: string;
  grouping: ReportGrouping;
  timeZone: string;
  generatedAt: Date;
  generatedOn: string;
  groups: ReportGroup[];
  totals: { entries: number; activeDays: number };
  openItems: Array<{ date: string; project: string; text: string }>;
  documents: Array<{ filename: string; project: string; uploaded: string }>;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
}

/** Group key and heading for a work date. */
export function groupFor(date: string, grouping: ReportGrouping): { key: string; label: string } {
  if (grouping === "monthly") {
    const [y, m] = date.split("-").map(Number);
    return { key: date.slice(0, 7), label: `${MONTHS[m - 1]} ${y}` };
  }
  if (grouping === "weekly") {
    const start = weekStart(date);
    return { key: start, label: `Week of ${formatDay(start)}` };
  }
  return { key: date, label: formatDay(date) };
}

/** Counts and lists for the cover and executive summary, taken only from the entries' insights. */
export function highlightsOf(entries: Array<{ moduleName?: string; insights?: { workItems?: Array<{ status: string }>; bugsFixed?: string[]; featuresImplemented?: string[]; accomplishments?: string[]; technologies?: string[] } }>): ReportHighlights {
  const items = entries.flatMap((e) => e.insights?.workItems ?? []);
  const modules = new Map<string, number>();
  for (const e of entries) if (e.moduleName) modules.set(e.moduleName, (modules.get(e.moduleName) ?? 0) + 1);
  const tech = new Map<string, number>();
  for (const t of entries.flatMap((e) => e.insights?.technologies ?? [])) tech.set(t, (tech.get(t) ?? 0) + 1);
  return {
    itemsDone: items.filter((w) => w.status === "implemented").length,
    itemsInProgress: items.filter((w) => w.status === "in_progress").length,
    itemsPlanned: items.filter((w) => w.status === "planned").length,
    bugsFixed: entries.reduce((n, e) => n + (e.insights?.bugsFixed?.length ?? 0), 0),
    features: entries.reduce((n, e) => n + (e.insights?.featuresImplemented?.length ?? 0), 0),
    modules: Array.from(modules, ([name, count]) => ({ name, entries: count })).sort((a, b) => b.entries - a.entries),
    topAccomplishments: entries.flatMap((e) => e.insights?.accomplishments ?? []).slice(-8),
    technologies: Array.from(tech).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t),
  };
}

/**
 * Progress reports built only from saved entries. Filtering uses each entry's work date (the
 * day the work happened, in the author's time zone), not the time it was recorded.
 */
export class ReportService {
  async build(scope: AccessScope, query: ReportQuery): Promise<ReportData> {
    const [user, workspace] = await Promise.all([
      User.findById(scope.userId).select("timezone name email").lean(),
      Workspace.findById(scope.workspaceId).select("name").lean(),
    ]);
    const timeZone = user?.timezone || "UTC";
    const projectFilter: Record<string, unknown> = { workspaceId: scope.workspaceId };
    let projectNames: string[];
    let projectIds: Id[] | undefined;
    let columns: ReportColumnKey[];
    if (query.projectId) {
      const project = await Project.findOne({ _id: toObjectId(query.projectId, "project identifier"), workspaceId: scope.workspaceId }).select("name reportColumns").lean();
      if (!project) throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
      projectIds = [project._id];
      projectNames = [project.name];
      columns = normaliseReportColumns(project.reportColumns);
    } else {
      const projects = await Project.find(projectFilter).select("name").lean();
      projectNames = projects.map((p) => p.name);
      columns = normaliseReportColumns(DEFAULT_REPORT_COLUMNS);
      // Every row needs its project when several projects are shown.
      columns.splice(1, 0, "project");
    }

    const filter = {
      workspaceId: scope.workspaceId,
      ...(projectIds ? { projectId: { $in: projectIds } } : {}),
      ...(query.moduleName ? { moduleName: query.moduleName } : {}),
      workDate: { $gte: query.from, $lte: query.to },
    };
    const total = await ProgressEntry.countDocuments(filter);
    if (total > MAX_REPORT_ENTRIES) throw new ValidationError(`This period has ${total} entries; narrow the range (max ${MAX_REPORT_ENTRIES}).`);

    const entries = await ProgressEntry.find(filter).select("-searchText -idempotencyKey").sort({ workDate: 1, createdAt: 1, _id: 1 }).lean();
    const names = new Map((await Project.find({ _id: { $in: Array.from(new Set(entries.map((e) => e.projectId.toString()))) }, workspaceId: scope.workspaceId }).select("name").lean()).map((p) => [p._id.toString(), p.name]));

    const groups = new Map<string, ReportGroup>();
    const openItems: ReportData["openItems"] = [];
    for (const e of entries) {
      // Report text reads in the author's own voice ("I fixed…"), also for entries saved before that rule.
      const i = e.insights ? firstPersonInsights(e.insights) : undefined;
      const enriched = e.enrichment?.status === "completed" && !!i?.summary;
      const project = names.get(e.projectId.toString()) ?? "";
      const row: ReportRow = {
        entryId: e._id.toString(),
        date: e.workDate,
        project,
        module: e.moduleName ?? "",
        workItems: i?.workItems?.map((w) => ({ text: w.text, status: w.status })) ?? [],
        tags: e.tags ?? [],
        original: e.originalInput,
        summary: enriched ? i!.summary : e.originalInput.length > 220 ? `${e.originalInput.slice(0, 219)}…` : e.originalInput,
        description: enriched && i!.description ? i!.description : e.originalInput,
        accomplishments: i?.accomplishments ?? [],
        issues: [...(i?.bugsFixed ?? []), ...(i?.problemsInvestigated ?? [])],
        solutions: i?.solutionsApplied ?? [],
        technologies: i?.technologies ?? [],
        modules: [...(i?.modulesAffected ?? []), ...(i?.apisAffected ?? [])],
        pending: [...(i?.pendingWork ?? []), ...(i?.followUps ?? []), ...(i?.blockers ?? []).map((b) => `Blocker: ${b}`)],
        aiEnriched: enriched,
      };
      for (const text of row.pending) openItems.push({ date: e.workDate, project, text });
      const { key, label } = groupFor(e.workDate, query.grouping);
      if (!groups.has(key)) groups.set(key, { key, label, rows: [] });
      groups.get(key)!.rows.push(row);
    }

    // Documents uploaded during the period (by upload instant within the period in the user's zone).
    const bounds = dateRangeBounds(query.from, query.to, timeZone);
    const files = await File.find({
      workspaceId: scope.workspaceId,
      ...(projectIds ? { projectId: { $in: projectIds } } : {}),
      lifecycle: "active",
      status: "ready",
      createdAt: { $gte: bounds.start, $lt: bounds.end },
    })
      .select("originalFilename projectId createdAt")
      .sort({ createdAt: 1 })
      .limit(200)
      .lean();
    const fileProjects = new Map((await Project.find({ _id: { $in: files.map((f) => f.projectId) }, workspaceId: scope.workspaceId }).select("name").lean()).map((p) => [p._id.toString(), p.name]));

    const now = new Date();
    return {
      title: query.projectId ? `${projectNames[0]} — Progress Report` : "Progress Report — All Projects",
      projectNames,
      columns,
      orientation: query.orientation,
      moduleName: query.moduleName ?? null,
      preparedBy: { name: user?.name ?? "", email: user?.email ?? "" },
      preparedFor: query.preparedFor || null,
      workspaceName: workspace?.name ?? "",
      coverLetter: query.coverLetter,
      highlights: highlightsOf(entries),
      from: query.from,
      to: query.to,
      grouping: query.grouping,
      timeZone,
      generatedAt: now,
      generatedOn: localDateString(now, timeZone),
      groups: Array.from(groups.values()),
      totals: { entries: entries.length, activeDays: new Set(entries.map((e) => e.workDate)).size },
      openItems: openItems.slice(-60),
      documents: files.map((f) => ({ filename: f.originalFilename, project: fileProjects.get(f.projectId.toString()) ?? "", uploaded: localDateString(f.createdAt, timeZone) })),
    };
  }
}

export const reportService = new ReportService();
