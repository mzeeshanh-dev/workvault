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
import { fileService } from "@/modules/files/file.service";

type Id = mongoose.Types.ObjectId;

const statusSchema = z.enum(["planning", "active", "on_hold", "completed", "archived"]);
const stringList = z.array(z.string().trim().min(1).max(200)).max(50);

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required").max(120),
  description: z.string().trim().max(5000).optional(),
  objectives: stringList.optional(),
  status: statusSchema.exclude(["archived"]).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
  technologies: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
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
        .select("name slug description status technologies startDate endDate createdAt updatedAt")
        .sort({ updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Project.countDocuments(query),
    ]);

    // Document counts for the listed projects in one aggregation.
    const counts = await ProjectDocument.aggregate<{ _id: Id; count: number }>([
      { $match: { workspaceId, projectId: { $in: projects.map((p) => p._id) }, status: { $ne: "archived" } } },
      { $group: { _id: "$projectId", count: { $sum: 1 } } },
    ]);
    const countById = new Map(counts.map((c) => [c._id.toString(), c.count]));

    return {
      projects: projects.map((p) => ({ ...p, documentCount: countById.get(p._id.toString()) ?? 0 })),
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

    const [docStats, fileStats] = await Promise.all([
      ProjectDocument.aggregate<{ _id: string; count: number; words: number }>([
        { $match: { workspaceId, projectId } },
        { $group: { _id: "$status", count: { $sum: 1 }, words: { $sum: "$wordCount" } } },
      ]),
      File.aggregate<{ count: number; bytes: number }>([
        { $match: { workspaceId, projectId, isDeleted: false, status: "ready" } },
        { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: "$fileSize" } } },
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
    for (const key of ["name", "description", "objectives", "status", "startDate", "endDate", "technologies"] as const) {
      if (input[key] !== undefined) set[key] = input[key];
    }

    const project = await Project.findOneAndUpdate({ _id: projectId, workspaceId }, { $set: set }, { new: true, runValidators: true });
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
   * Permanently deletes a project and everything in it. Stored files are removed from
   * Cloudinary; any that fail are flagged `storageCleanupPending` for `npm run storage:cleanup`.
   */
  async deleteProject(workspaceId: Id, projectId: Id, userId: Id) {
    const project = await Project.findOne({ _id: projectId, workspaceId }).select("name").lean();
    if (!project) {
      throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
    }

    const fileCleanup = await fileService.deleteAllForProject(workspaceId, projectId);

    await Promise.all([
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
