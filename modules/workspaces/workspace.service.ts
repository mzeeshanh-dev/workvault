import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { User } from "@/infrastructure/database/models/User";
import { Workspace } from "@/infrastructure/database/models/Workspace";
import { WorkspaceMember, WorkspaceRole } from "@/infrastructure/database/models/WorkspaceMember";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { ForbiddenError } from "@/lib/errors";
import { slugify } from "@/lib/utils";

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  isPersonal: boolean;
  role: WorkspaceRole;
}

export class WorkspaceService {
  async listForUser(userId: mongoose.Types.ObjectId): Promise<WorkspaceSummary[]> {
    const memberships = await WorkspaceMember.find({ userId }).select("workspaceId role").lean();
    if (memberships.length === 0) return [];

    const workspaces = await Workspace.find({ _id: { $in: memberships.map((m) => m.workspaceId) } })
      .select("name slug isPersonal")
      .lean();
    const byId = new Map(workspaces.map((w) => [w._id.toString(), w]));

    return memberships
      .map((m) => {
        const ws = byId.get(m.workspaceId.toString());
        return ws
          ? { id: ws._id.toString(), name: ws.name, slug: ws.slug, isPersonal: ws.isPersonal, role: m.role }
          : null;
      })
      .filter((w): w is WorkspaceSummary => w !== null);
  }

  async create(userId: mongoose.Types.ObjectId, name: string): Promise<WorkspaceSummary> {
    const baseSlug = slugify(name) || "workspace";
    const slug = (await Workspace.exists({ slug: baseSlug })) ? `${baseSlug}-${crypto.randomBytes(3).toString("hex")}` : baseSlug;

    const workspace = await Workspace.create({
      name,
      slug,
      ownerId: userId,
      isPersonal: false,
      settings: { allowMemberInvites: true, defaultRole: "MEMBER" },
    });
    await WorkspaceMember.create({ workspaceId: workspace._id, userId, role: "WORKSPACE_OWNER" });

    await AuditLog.create({
      actorId: userId,
      action: "WORKSPACE_CREATED",
      targetType: "WORKSPACE",
      targetId: workspace._id,
      workspaceId: workspace._id,
    });

    return { id: workspace._id.toString(), name: workspace.name, slug: workspace.slug, isPersonal: false, role: "WORKSPACE_OWNER" };
  }

  /** Switches the active workspace. Membership is required for every user, including Super Admins. */
  async switchActive(userId: mongoose.Types.ObjectId, workspaceId: mongoose.Types.ObjectId): Promise<WorkspaceSummary> {
    const member = await WorkspaceMember.findOne({ workspaceId, userId }).select("role").lean();
    const workspace = member ? await Workspace.findById(workspaceId).select("name slug isPersonal").lean() : null;
    if (!member || !workspace) {
      throw new ForbiddenError("You are not a member of this workspace", "WORKSPACE_ACCESS_DENIED");
    }

    await User.updateOne({ _id: userId }, { $set: { activeWorkspaceId: workspaceId } });
    return { id: workspace._id.toString(), name: workspace.name, slug: workspace.slug, isPersonal: workspace.isPersonal, role: member.role };
  }
}

export const workspaceService = new WorkspaceService();
