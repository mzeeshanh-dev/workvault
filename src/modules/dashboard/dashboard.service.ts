import "server-only";
import mongoose from "mongoose";
import { Project } from "@/infrastructure/database/models/Project";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { File } from "@/infrastructure/database/models/File";
import { User } from "@/infrastructure/database/models/User";
import { GroqUsageEvent } from "@/infrastructure/database/models/GroqUsageEvent";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { addDays, localDateString, weekStart } from "@/lib/time/timezone";
import type { AccessScope } from "@/lib/security/access-scope";
import { toEntryView } from "@/modules/progress/progress-entry.service";
import { toFileView } from "@/modules/files/file.service";

type Id = mongoose.Types.ObjectId;

const TIMELINE_DAYS = 30;

/** Dashboard figures computed from MongoDB on request. Nothing is estimated or hard-coded. */
export class DashboardService {
  async getStats(scope: AccessScope) {
    const { workspaceId, userId } = scope;
    const timeZone = (await User.findById(userId).select("timezone").lean())?.timezone || "UTC";
    const today = localDateString(new Date(), timeZone);
    const monday = weekStart(today);
    const monthStart = `${today.slice(0, 7)}-01`;
    const timelineStart = addDays(today, -(TIMELINE_DAYS - 1));
    const followUpStart = addDays(today, -30);

    const [projects, periodCounts, perDay, recentEntries, recentFiles, pendingFiles, pendingEnrichment, followUpRows, noteCount, aiUsage, activeKeys] = await Promise.all([
      Project.aggregate<{ _id: string; count: number }>([{ $match: { workspaceId } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      ProgressEntry.aggregate<{ today: number; week: number; month: number; total: number }>([
        { $match: { workspaceId } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            today: { $sum: { $cond: [{ $eq: ["$workDate", today] }, 1, 0] } },
            week: { $sum: { $cond: [{ $and: [{ $gte: ["$workDate", monday] }, { $lte: ["$workDate", today] }] }, 1, 0] } },
            month: { $sum: { $cond: [{ $and: [{ $gte: ["$workDate", monthStart] }, { $lte: ["$workDate", today] }] }, 1, 0] } },
          },
        },
      ]),
      ProgressEntry.aggregate<{ _id: string; count: number }>([
        { $match: { workspaceId, workDate: { $gte: timelineStart, $lte: today } } },
        { $group: { _id: "$workDate", count: { $sum: 1 } } },
      ]),
      ProgressEntry.find({ workspaceId }).select("-searchText -idempotencyKey").sort({ workDate: -1, createdAt: -1 }).limit(8).lean(),
      File.find({ workspaceId, lifecycle: "active", status: "ready" })
        .select("originalFilename extension mimeType fileSize projectId folderId ownerId ingestion lifecycle createdAt")
        .populate("projectId", "name")
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      File.countDocuments({ workspaceId, lifecycle: "active", status: "ready", "ingestion.status": { $in: ["queued", "processing", "failed"] } }),
      ProgressEntry.countDocuments({ workspaceId, "enrichment.status": { $in: ["pending", "processing", "failed"] } }),
      ProgressEntry.find({
        workspaceId,
        workDate: { $gte: followUpStart },
        $or: [{ "insights.pendingWork.0": { $exists: true } }, { "insights.followUps.0": { $exists: true } }, { "insights.blockers.0": { $exists: true } }],
      })
        .select("projectId workDate insights.pendingWork insights.followUps insights.blockers insights.accomplishments")
        .sort({ workDate: -1 })
        .limit(15)
        .lean(),
      ProjectDocument.countDocuments({ workspaceId, status: { $ne: "archived" } }),
      // AI usage is personal (keys belong to the user), so it is scoped by user, not workspace.
      GroqUsageEvent.aggregate<{ requests: number; tokens: number }>([
        { $match: { userId, timestamp: { $gte: new Date(Date.now() - 86_400_000) } } },
        { $group: { _id: null, requests: { $sum: 1 }, tokens: { $sum: "$totalTokens" } } },
      ]),
      GroqCredential.countDocuments({ userId, isActive: true, isValid: true }),
    ]);

    // Line-chart series: items completed per day, entries per day for the three busiest projects, and AI calls per day.
    const [donePerDay, projectPerDay, aiPerDay] = await Promise.all([
      ProgressEntry.aggregate<{ _id: string; done: number }>([
        { $match: { workspaceId, workDate: { $gte: timelineStart, $lte: today } } },
        { $project: { workDate: 1, done: { $size: { $filter: { input: { $ifNull: ["$insights.workItems", []] }, cond: { $eq: ["$$this.status", "implemented"] } } } } } },
        { $group: { _id: "$workDate", done: { $sum: "$done" } } },
      ]),
      ProgressEntry.aggregate<{ _id: { p: Id; d: string }; count: number }>([
        { $match: { workspaceId, workDate: { $gte: timelineStart, $lte: today } } },
        { $group: { _id: { p: "$projectId", d: "$workDate" }, count: { $sum: 1 } } },
      ]),
      GroqUsageEvent.aggregate<{ _id: string; calls: number }>([
        { $match: { userId, timestamp: { $gte: new Date(Date.now() - TIMELINE_DAYS * 86_400_000) } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$timestamp", timezone: timeZone } }, calls: { $sum: 1 } } },
      ]),
    ]);

    const accomplishmentRows = await ProgressEntry.find({ workspaceId, workDate: { $gte: addDays(today, -14) }, "insights.accomplishments.0": { $exists: true } })
      .select("projectId workDate insights.accomplishments")
      .sort({ workDate: -1 })
      .limit(10)
      .lean();

    const projectTotals = new Map<string, number>();
    for (const r of projectPerDay) projectTotals.set(r._id.p.toString(), (projectTotals.get(r._id.p.toString()) ?? 0) + r.count);
    const topProjects = Array.from(projectTotals).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id);

    const projectIds = [...[...recentEntries, ...followUpRows, ...accomplishmentRows].map((e) => e.projectId as Id), ...topProjects.map((id) => new mongoose.Types.ObjectId(id))];
    const names = new Map(
      (await Project.find({ _id: { $in: projectIds }, workspaceId }).select("name").lean()).map((p) => [p._id.toString(), p.name])
    );
    const nameOf = (id: Id) => names.get(id.toString()) ?? "";

    const byStatus = Object.fromEntries(projects.map((p) => [p._id, p.count])) as Record<string, number>;
    const counts = new Map(perDay.map((d) => [d._id, d.count]));
    const done = new Map(donePerDay.map((d) => [d._id, d.done]));
    const ai = new Map(aiPerDay.map((d) => [d._id, d.calls]));
    const perProject = new Map(projectPerDay.map((r) => [`${r._id.p.toString()}|${r._id.d}`, r.count]));
    const days = Array.from({ length: TIMELINE_DAYS }, (_, i) => addDays(timelineStart, i));

    return {
      today,
      timeZone,
      projects: {
        total: projects.filter((p) => p._id !== "archived").reduce((s, p) => s + p.count, 0),
        active: byStatus.active ?? 0,
        archived: byStatus.archived ?? 0,
      },
      progress: {
        today: periodCounts[0]?.today ?? 0,
        thisWeek: periodCounts[0]?.week ?? 0,
        thisMonth: periodCounts[0]?.month ?? 0,
        total: periodCounts[0]?.total ?? 0,
        pendingEnrichment,
      },
      timeline: days.map((date) => ({ date, entries: counts.get(date) ?? 0, itemsDone: done.get(date) ?? 0, aiCalls: ai.get(date) ?? 0 })),
      projectTimeline: topProjects.map((id) => ({
        projectId: id,
        name: names.get(id) ?? "Project",
        points: days.map((date) => ({ date, value: perProject.get(`${id}|${date}`) ?? 0 })),
      })),
      recentActivity: recentEntries.map((e) => toEntryView(e, nameOf(e.projectId))),
      recentAccomplishments: accomplishmentRows
        .flatMap((e) => (e.insights?.accomplishments ?? []).map((text) => ({ text, workDate: e.workDate, projectName: nameOf(e.projectId), entryId: e._id.toString() })))
        .slice(0, 10),
      followUps: followUpRows
        .flatMap((e) => [
          ...(e.insights?.blockers ?? []).map((text) => ({ kind: "blocker" as const, text })),
          ...(e.insights?.pendingWork ?? []).map((text) => ({ kind: "pending" as const, text })),
          ...(e.insights?.followUps ?? []).map((text) => ({ kind: "follow_up" as const, text })),
        ].map((item) => ({ ...item, workDate: e.workDate, projectName: nameOf(e.projectId), entryId: e._id.toString() })))
        .slice(0, 12),
      documents: { recent: recentFiles.map((f) => toFileView(f as Parameters<typeof toFileView>[0])), pendingProcessing: pendingFiles },
      notes: { total: noteCount },
      ai: { activeKeys, requests24h: aiUsage[0]?.requests ?? 0, tokens24h: aiUsage[0]?.tokens ?? 0 },
    };
  }
}

export const dashboardService = new DashboardService();
