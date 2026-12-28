import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { Project, ProjectStatus } from "@/infrastructure/database/models/Project";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { DocumentVersion } from "@/infrastructure/database/models/DocumentVersion";
import { File } from "@/infrastructure/database/models/File";
import { Folder } from "@/infrastructure/database/models/Folder";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { NotFoundError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";
import { slugify } from "@/lib/utils";
import { MAX_PROJECT_MODULES, REPORT_COLUMN_KEYS, normaliseReportColumns } from "@/lib/reports/report-columns";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { ProgressEntryVersion } from "@/infrastructure/database/models/ProgressEntryVersion";
import type { AccessScope } from "@/lib/security/access-scope";
import { fileDeletionService } from "@/modules/files/file-deletion.service";

type Id = mongoose.Types.ObjectId;

const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "archived"]);
const stringList = z.array(z.string().trim().min(1).max(200)).max(50);
/** http(s) URL or empty string (clears the field). */
const optionalUrl = z
  .union([z.literal(""), z.string().trim().url("Enter a full URL").max(500).refine((u) => /^https?:\/\//i.test(u), "Only http(s) URLs are allowed")])
  .optional();

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(120),
  description: z.string().trim().max(5000).optional(),
  objectives: stringList.optional(),
  status: statusSchema.exclude(["archived"]).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  technologies: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  repositoryUrl: optionalUrl,
  deploymentUrl: optionalUrl,
  /** Parts of the project progress is recorded against (asked at creation; editable). */
  modules: z
    .array(z.object({ name: z.string().trim().min(1).max(80), description: z.string().trim().max(300).optional() }))
    .max(MAX_PROJECT_MODULES)
    .refine((mods) => new Set(mods.map((m) => m.name.toLowerCase())).size === mods.length, "Module names must be unique")
    .optional(),
  /** Columns the project's progress reports show. */
  reportColumns: z.array(z.enum(REPORT_COLUMN_KEYS)).max(REPORT_COLUMN_KEYS.length).optional().transform((c) => (c ? normaliseReportColumns(c) : undefined)),
});

export const updateProjectSchema = createProjectSchema.partial().extend({ status: statusSchema.optional() });

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export interface ListProjectsOptions {
  /** `current` (default) = everything except archived. */
  status?: "current" | "all" | ProjectStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export class ProjectService {
  async listProjects(workspaceId: Id, options: ListProjectsOptions = {}) {
    const query: Record<string, unknown> = { workspaceId };

    const status = options.status ?? "current";
    if (status === "current") query.status = { $ne: "archived" };
    else if (status !== "all") query.status = status;

    if (options.search?.trim()) {
      const regex = containsRegex(options.search);
      query.$or = [{ name: regex }, { description: regex }, { technologies: regex }];
    }

    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(Math.max(1, options.limit ?? 50), 100);

    const [projects, total] = await Promise.all([
      Project.find(query)
        .select("name slug description status technologies repositoryUrl deploymentUrl modules reportColumns startDate endDate createdAt updatedAt")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Project.countDocuments(query),
    ]);

    // Note, file and progress counts for the listed projects, one aggregation each.
    const ids = projects.map((p) => p._id);
    const [docCounts, entryStats, fileCounts] = await Promise.all([
      ProjectDocument.aggregate<{ _id: Id; count: number }>([
        { $match: { workspaceId, projectId: { $in: ids }, status: { $ne: "archived" } } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } },
      ]),
      ProgressEntry.aggregate<{ _id: Id; count: number; lastWorkDate: string }>([
        { $match: { workspaceId, projectId: { $in: ids } } },
        { $group: { _id: "$projectId", count: { $sum: 1 }, lastWorkDate: { $max: "$workDate" } } },
      ]),
      File.aggregate<{ _id: Id; count: number }>([
        { $match: { workspaceId, projectId: { $in: ids }, lifecycle: "active", status: "ready" } },
        { $group: { _id: "$projectId", count: { $sum: 1 } } },
      ]),
    ]);
    const docsById = new Map(docCounts.map((c) => [c._id.toString(), c.count]));
    const entriesById = new Map(entryStats.map((c) => [c._id.toString(), c]));
    const filesById = new Map(fileCounts.map((c) => [c._id.toString(), c.count]));

    return {
      projects: projects.map((p) => {
        const id = p._id.toString();
        return {
          ...p,
          documentCount: docsById.get(id) ?? 0,
          entryCount: entriesById.get(id)?.count ?? 0,
          lastWorkDate: entriesById.get(id)?.lastWorkDate ?? null,
          fileCount: filesById.get(id) ?? 0,
        };
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getProject(workspaceId: Id, projectId: Id) {
    const project = await Project.findOne({ _id: projectId, workspaceId }).lean();
    if (!project) {
      throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    }

    const [docStats, fileStats, entryStats] = await Promise.all([
      ProjectDocument.aggregate<{ _id: string; count: number; words: number }>([
        { $match: { workspaceId, projectId } },
        { $group: { _id: "$status", count: { $sum: 1 }, words: { $sum: "$wordCount" } } },
      ]),
      File.aggregate<{ count: number; bytes: number }>([
        { $match: { workspaceId, projectId, lifecycle: "active", status: "ready" } },
        { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: "$fileSize" } } },
      ]),
      ProgressEntry.aggregate<{ count: number; firstWorkDate: string; lastWorkDate: string }>([
        { $match: { workspaceId, projectId } },
        { $group: { _id: null, count: { $sum: 1 }, firstWorkDate: { $min: "$workDate" }, lastWorkDate: { $max: "$workDate" } } },
      ]),
    ]);

    const byStatus = Object.fromEntries(docStats.map((s) => [s._id, s.count])) as Record<string, number>;
    return {
      ...project,
      statistics: {
        documents: (byStatus.draft ?? 0) + (byStatus.published ?? 0),
        drafts: byStatus.draft ?? 0,
        published: byStatus.published ?? 0,
        archived: byStatus.archived ?? 0,
        words: docStats.filter((s) => s._id !== "archived").reduce((sum, s) => sum + s.words, 0),
        files: fileStats[0]?.count ?? 0,
        storageBytes: fileStats[0]?.bytes ?? 0,
        progressEntries: entryStats[0]?.count ?? 0,
        firstWorkDate: entryStats[0]?.firstWorkDate ?? null,
        lastWorkDate: entryStats[0]?.lastWorkDate ?? null,
      },
    };
  }

  async createProject(workspaceId: Id, userId: Id, input: CreateProjectInput) {
    const baseSlug = slugify(input.name) || "project";
    const slug = (await Project.exists({ workspaceId, slug: baseSlug }))
      ? `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`
      : baseSlug;

    const project = await Project.create({
      name: input.name,
      slug,
      description: input.description ?? "",
      workspaceId,
      createdBy: userId,
      objectives: input.objectives ?? [],
      status: input.status ?? "active",
      startDate: input.startDate,
      endDate: input.endDate,
      technologies: input.technologies ?? [],
      repositoryUrl: input.repositoryUrl || undefined,
      deploymentUrl: input.deploymentUrl || undefined,
      modules: (input.modules ?? []).map((m) => ({ name: m.name, description: m.description, status: "active" })),
      reportColumns: normaliseReportColumns(input.reportColumns),
    });

    await AuditLog.create({
      actorId: userId,
      action: "PROJECT_CREATED",
      targetType: "PROJECT",
      targetId: project._id,
      workspaceId,
      metadata: { name: project.name },
    });

    return project;
  }

  async updateProject(workspaceId: Id, projectId: Id, userId: Id, input: UpdateProjectInput) {
    const set: Record<string, unknown> = {};
    const unset: Record<string, 1> = {};
    for (const key of ["name", "description", "objectives", "status", "startDate", "endDate", "technologies", "repositoryUrl", "deploymentUrl", "reportColumns"] as const) {
      if (input[key] === "") unset[key] = 1;
      else if (input[key] !== undefined) set[key] = input[key];
    }
    if (input.modules !== undefined) set.modules = input.modules.map((m) => ({ name: m.name, description: m.description, status: "active" }));

    const project = await Project.findOneAndUpdate(
      { _id: projectId, workspaceId },
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { returnDocument: "after", runValidators: true }
    );
    if (!project) {
      throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    }

    await AuditLog.create({
      actorId: userId,
      action: input.status === "archived" ? "PROJECT_ARCHIVED" : "PROJECT_UPDATED",
      targetType: "PROJECT",
      targetId: project._id,
      workspaceId,
      metadata: { fields: Object.keys(set) },
    });

    return project;
  }

  /**
   * Permanently deletes a project and everything in it. Files go through the deletion state
   * machine; any whose Cloudinary deletion fails stay pending and are retried by the
   * maintenance cron (or `npm run maintenance`).
   */
  async deleteProject(scope: AccessScope, projectId: Id) {
    const { workspaceId, userId } = scope;
    const project = await Project.findOne({ _id: projectId, workspaceId }).select("name").lean();
    if (!project) {
      throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    }

    const fileCleanup = await fileDeletionService.deleteAllForProject(scope, projectId);
    const entryIds = (await ProgressEntry.find({ workspaceId, projectId }).select("_id").lean()).map((e) => e._id);

    await Promise.all([
      ProgressEntry.deleteMany({ workspaceId, projectId }),
      ProgressEntryVersion.deleteMany({ workspaceId, entryId: { $in: entryIds } }),
      ProjectDocument.deleteMany({ workspaceId, projectId }),
      DocumentVersion.deleteMany({ workspaceId, projectId }),
      Folder.deleteMany({ workspaceId, projectId }),
    ]);
    await Project.deleteOne({ _id: projectId, workspaceId });

    await AuditLog.create({
      actorId: userId,
      action: "PROJECT_DELETED",
      targetType: "PROJECT",
      targetId: projectId,
      workspaceId,
      metadata: { projectName: project.name, ...fileCleanup },
    });

    return { deleted: true, ...fileCleanup };
  }
}

export const projectService = new ProjectService();
