import "server-only";
import mongoose from "mongoose";
import { Project } from "@/infrastructure/database/models/Project";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { File } from "@/infrastructure/database/models/File";
import { GroqUsageEvent } from "@/infrastructure/database/models/GroqUsageEvent";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { buildPreview } from "@/lib/documents/tiptap";

type Id = mongoose.Types.ObjectId;

/** Dashboard figures computed from MongoDB on request. Nothing here is estimated or hard-coded. */
export class DashboardService {
  async getStats(workspaceId: Id, userId: Id) {
    const now = Date.now();
    const weekAgo = new Date(now - 7 * 86_400_000);
    const dayAgo = new Date(now - 86_400_000);

    const [projectCounts, docCounts, updatedThisWeek, recentDocuments, projectActivity, storage, aiUsage, credentialCount] =
      await Promise.all([
        Project.aggregate<{ _id: string; count: number }>([
          { $match: { workspaceId } },
          { $group: { _id: "$status", count: { $sum: 1 } } },
        ]),
        ProjectDocument.aggregate<{ _id: string; count: number; words: number }>([
          { $match: { workspaceId } },
          { $group: { _id: "$status", count: { $sum: 1 }, words: { $sum: "$wordCount" } } },
        ]),
        ProjectDocument.countDocuments({ workspaceId, status: { $ne: "archived" }, updatedAt: { $gte: weekAgo } }),
        ProjectDocument.find({ workspaceId, status: { $ne: "archived" } })
          .select("title type status plainText revision projectId updatedBy updatedAt")
          .populate("projectId", "name")
          .populate("updatedBy", "name")
          .sort({ updatedAt: -1 })
          .limit(6)
          .lean(),
        ProjectDocument.aggregate<{ _id: Id; documents: number; lastUpdated: Date; name: string; status: string }>([
          { $match: { workspaceId, status: { $ne: "archived" } } },
          { $group: { _id: "$projectId", documents: { $sum: 1 }, lastUpdated: { $max: "$updatedAt" } } },
          { $sort: { lastUpdated: -1 } },
          { $limit: 5 },
          { $lookup: { from: "projects", localField: "_id", foreignField: "_id", as: "project" } },
          { $unwind: "$project" },
          { $project: { documents: 1, lastUpdated: 1, name: "$project.name", status: "$project.status" } },
        ]),
        File.aggregate<{ files: number; bytes: number }>([
          { $match: { workspaceId, isDeleted: false, status: "ready" } },
          { $group: { _id: null, files: { $sum: 1 }, bytes: { $sum: "$fileSize" } } },
        ]),
        // AI usage is personal (keys belong to the user), so it is scoped by user, not workspace.
        GroqUsageEvent.aggregate<{ requests: number; tokens: number }>([
          { $match: { userId, timestamp: { $gte: dayAgo } } },
          { $group: { _id: null, requests: { $sum: 1 }, tokens: { $sum: "$totalTokens" } } },
        ]),
        GroqCredential.countDocuments({ userId, isActive: true, isValid: true }),
      ]);

    const projectsBy = Object.fromEntries(projectCounts.map((p) => [p._id, p.count])) as Record<string, number>;
    const docsBy = Object.fromEntries(docCounts.map((d) => [d._id, d.count])) as Record<string, number>;

    return {
      projects: {
        active: projectsBy.active ?? 0,
        total: projectCounts.filter((p) => p._id !== "archived").reduce((s, p) => s + p.count, 0),
        archived: projectsBy.archived ?? 0,
      },
      documents: {
        total: (docsBy.draft ?? 0) + (docsBy.published ?? 0),
        drafts: docsBy.draft ?? 0,
        published: docsBy.published ?? 0,
        updatedThisWeek,
        words: docCounts.filter((d) => d._id !== "archived").reduce((s, d) => s + d.words, 0),
      },
      storage: { files: storage[0]?.files ?? 0, bytes: storage[0]?.bytes ?? 0 },
      ai: { activeKeys: credentialCount, requests24h: aiUsage[0]?.requests ?? 0, tokens24h: aiUsage[0]?.tokens ?? 0 },
      recentDocuments: recentDocuments.map((d) => ({ ...d, plainText: buildPreview(d.plainText ?? "", 160) })),
      projectActivity: projectActivity.map((p) => ({ id: p._id.toString(), name: p.name, status: p.status, documents: p.documents, lastUpdated: p.lastUpdated })),
    };
  }
}

export const dashboardService = new DashboardService();
