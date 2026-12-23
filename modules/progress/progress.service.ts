import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { ProgressReport, IProgressColumn } from "@/infrastructure/database/models/ProgressReport";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { Project } from "@/infrastructure/database/models/Project";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { NotFoundError, ValidationError } from "@/lib/errors";

type Id = mongoose.Types.ObjectId;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const columnSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]{1,40}$/, "Column keys use lowercase letters, digits and _"),
  label: z.string().trim().min(1).max(60),
  kind: z.enum(["select", "text", "longtext"]),
  options: z.array(z.string().trim().min(1).max(80)).max(100).default([]),
  aiSummarize: z.boolean().default(false),
});

export const reportInputSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(150),
  cadence: z.enum(["daily", "weekly", "monthly"]).default("daily"),
  columns: z
    .array(columnSchema)
    .min(1, "Add at least one column")
    .max(12)
    .refine((cols) => new Set(cols.map((c) => c.key)).size === cols.length, "Column keys must be unique"),
});

export const reportUpdateSchema = reportInputSchema.partial().extend({ archived: z.boolean().optional() });

const isoDate = z.string().regex(DATE, "Use YYYY-MM-DD").refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Invalid date");

export const entryInputSchema = z.object({
  date: isoDate,
  values: z.record(z.string().max(10_000)).default({}),
  originalValues: z.record(z.string().max(10_000)).default({}),
  details: z
    .object({
      activity: z.string().max(500).optional(),
      outcome: z.string().max(1000).optional(),
      status: z.enum(["completed", "in_progress", "blocked", "planned"]).optional(),
      blockers: z.array(z.string().max(500)).max(20).default([]),
      nextSteps: z.array(z.string().max(500)).max(20).default([]),
    })
    .optional(),
});

export type ReportInput = z.infer<typeof reportInputSchema>;
export type EntryInput = z.infer<typeof entryInputSchema>;

/** Default columns, based on common engineering daily-log fields (date is implicit). */
export const DEFAULT_COLUMNS: IProgressColumn[] = [
  { key: "module", label: "Module", kind: "select", options: [], aiSummarize: false },
  { key: "member", label: "Member", kind: "select", options: [], aiSummarize: false },
  { key: "stakeholder", label: "Stakeholder", kind: "select", options: [], aiSummarize: false },
  { key: "status", label: "Status", kind: "select", options: ["Completed", "In progress", "Blocked", "Planned"], aiSummarize: false },
  { key: "description", label: "Description", kind: "longtext", options: [], aiSummarize: true },
];

export class ProgressService {
  async listReports(workspaceId: Id, projectId: Id) {
    const reports = await ProgressReport.find({ workspaceId, projectId, archived: false }).sort({ updatedAt: -1 }).lean();
    const counts = await ProgressEntry.aggregate<{ _id: Id; entries: number; lastDate: string }>([
      { $match: { workspaceId, reportId: { $in: reports.map((r) => r._id) } } },
      { $group: { _id: "$reportId", entries: { $sum: 1 }, lastDate: { $max: "$date" } } },
    ]);
    const byId = new Map(counts.map((c) => [c._id.toString(), c]));
    return reports.map((r) => ({ ...r, entries: byId.get(r._id.toString())?.entries ?? 0, lastDate: byId.get(r._id.toString())?.lastDate ?? null }));
  }

  async createReport(workspaceId: Id, projectId: Id, userId: Id, input: Partial<ReportInput> & { title: string }) {
    if (!(await Project.exists({ _id: projectId, workspaceId }))) throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    const report = await ProgressReport.create({
      workspaceId,
      projectId,
      createdBy: userId,
      title: input.title,
      cadence: input.cadence ?? "daily",
      columns: input.columns?.length ? input.columns : DEFAULT_COLUMNS,
    });
    await AuditLog.create({ actorId: userId, action: "PROGRESS_REPORT_CREATED", targetType: "PROGRESS_REPORT", targetId: report._id, workspaceId });
    return report;
  }

  async getReport(workspaceId: Id, reportId: Id) {
    const report = await ProgressReport.findOne({ _id: reportId, workspaceId }).populate("projectId", "name").lean();
    if (!report) throw new NotFoundError("Progress report not found", "PROGRESS_REPORT_NOT_FOUND");
    return report;
  }

  async updateReport(workspaceId: Id, reportId: Id, input: z.infer<typeof reportUpdateSchema>) {
    const report = await ProgressReport.findOneAndUpdate({ _id: reportId, workspaceId }, { $set: input }, { new: true, runValidators: true }).lean();
    if (!report) throw new NotFoundError("Progress report not found", "PROGRESS_REPORT_NOT_FOUND");
    return report;
  }

  async deleteReport(workspaceId: Id, reportId: Id) {
    const res = await ProgressReport.deleteOne({ _id: reportId, workspaceId });
    if (res.deletedCount === 0) throw new NotFoundError("Progress report not found", "PROGRESS_REPORT_NOT_FOUND");
    await ProgressEntry.deleteMany({ workspaceId, reportId });
    return { deleted: true };
  }

  /** Keeps only known column keys, and adds newly typed select values to the column's options. */
  private async normalizeValues(report: { _id: Id; columns: IProgressColumn[] }, values: Record<string, string>) {
    const out: Record<string, string> = {};
    const additions: Record<string, string[]> = {};
    for (const col of report.columns) {
      const v = values[col.key]?.trim();
      if (!v) continue;
      out[col.key] = v;
      if (col.kind === "select" && !col.options.includes(v)) (additions[col.key] ??= []).push(v);
    }
    if (Object.keys(out).length === 0) throw new ValidationError("Fill in at least one column");
    if (Object.keys(additions).length) {
      const columns = report.columns.map((c) => (additions[c.key] ? { ...c, options: [...c.options, ...additions[c.key]].slice(0, 100) } : c));
      await ProgressReport.updateOne({ _id: report._id }, { $set: { columns } });
    }
    return out;
  }

  async addEntry(workspaceId: Id, reportId: Id, userId: Id, input: EntryInput) {
    const report = await ProgressReport.findOne({ _id: reportId, workspaceId }).lean();
    if (!report) throw new NotFoundError("Progress report not found", "PROGRESS_REPORT_NOT_FOUND");
    const values = await this.normalizeValues(report, input.values);
    const entry = await ProgressEntry.create({
      reportId,
      workspaceId,
      projectId: report.projectId,
      date: input.date,
      values,
      originalValues: input.originalValues,
      details: input.details,
      createdBy: userId,
      updatedBy: userId,
    });
    await ProgressReport.updateOne({ _id: reportId }, { $set: { updatedAt: new Date() } });
    return entry;
  }

  async updateEntry(workspaceId: Id, entryId: Id, userId: Id, input: EntryInput) {
    const entry = await ProgressEntry.findOne({ _id: entryId, workspaceId });
    if (!entry) throw new NotFoundError("Entry not found", "PROGRESS_ENTRY_NOT_FOUND");
    const report = await ProgressReport.findOne({ _id: entry.reportId, workspaceId }).lean();
    if (!report) throw new NotFoundError("Progress report not found", "PROGRESS_REPORT_NOT_FOUND");
    entry.date = input.date;
    entry.values = await this.normalizeValues(report, input.values);
    entry.originalValues = input.originalValues;
    entry.details = input.details;
    entry.updatedBy = userId;
    entry.markModified("values");
    entry.markModified("originalValues");
    await entry.save();
    return entry;
  }

  async deleteEntry(workspaceId: Id, entryId: Id) {
    const res = await ProgressEntry.deleteOne({ _id: entryId, workspaceId });
    if (res.deletedCount === 0) throw new NotFoundError("Entry not found", "PROGRESS_ENTRY_NOT_FOUND");
    return { deleted: true };
  }

  async listEntries(workspaceId: Id, reportId: Id, range: { from?: string; to?: string } = {}) {
    const query: Record<string, unknown> = { workspaceId, reportId };
    if (range.from || range.to) query.date = { ...(range.from ? { $gte: range.from } : {}), ...(range.to ? { $lte: range.to } : {}) };
    return ProgressEntry.find(query).populate("createdBy", "name").sort({ date: -1, createdAt: -1 }).limit(2000).lean();
  }

  /** Distinct dates that have at least one entry (ascending) — the only selectable export dates. */
  async entryDates(workspaceId: Id, reportId: Id): Promise<string[]> {
    const dates = (await ProgressEntry.distinct("date", { workspaceId, reportId })) as string[];
    return dates.sort();
  }

  /** Export range must use dates that actually exist in the report, with from ≤ to. */
  async validateRange(workspaceId: Id, reportId: Id, from: string, to: string) {
    if (!DATE.test(from) || !DATE.test(to)) throw new ValidationError("Choose a start and end date");
    if (from > to) throw new ValidationError("The start date must be on or before the end date");
    const dates = await this.entryDates(workspaceId, reportId);
    if (!dates.includes(from) || !dates.includes(to)) {
      throw new ValidationError("Start and end dates must be dates that have progress entries", { availableDates: dates });
    }
  }
}

export const progressService = new ProgressService();
