import "server-only";
import mongoose from "mongoose";
import { User } from "@/infrastructure/database/models/User";
import { Session } from "@/infrastructure/database/models/Session";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { Project } from "@/infrastructure/database/models/Project";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import type { SystemRole } from "@/infrastructure/database/models/User";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";

type Id = mongoose.Types.ObjectId;

/**
 * Platform administration for Super Admins. Deliberately limited to account metadata and
 * counts: it exposes no progress text, note content, file content or API keys.
 */
export class AdminService {
  async listUsers(options: { search?: string; page?: number; limit?: number; status?: "active" | "suspended"; role?: SystemRole } = {}) {
    const query: Record<string, unknown> = {};
    if (options.search?.trim()) {
      const regex = containsRegex(options.search);
      query.$or = [{ email: regex }, { name: regex }];
    }
    if (options.status) query.status = options.status;
    if (options.role) query.systemRole = options.role;
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(Math.max(1, options.limit ?? 25), 100);

    const [users, total] = await Promise.all([
      User.find(query)
        .select("name email systemRole status lastLoginAt createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(query),
    ]);

    const ids = users.map((u) => u._id);
    const [entryCounts, projectCounts] = await Promise.all([
      ProgressEntry.aggregate<{ _id: Id; count: number; last: Date }>([
        { $match: { createdBy: { $in: ids } } },
        { $group: { _id: "$createdBy", count: { $sum: 1 }, last: { $max: "$createdAt" } } },
      ]),
      Project.aggregate<{ _id: Id; count: number }>([{ $match: { createdBy: { $in: ids } } }, { $group: { _id: "$createdBy", count: { $sum: 1 } } }]),
    ]);
    const entries = new Map(entryCounts.map((c) => [c._id.toString(), c]));
    const projects = new Map(projectCounts.map((c) => [c._id.toString(), c.count]));

    return {
      users: users.map((u) => ({
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        systemRole: u.systemRole,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
        projects: projects.get(u._id.toString()) ?? 0,
        entries: entries.get(u._id.toString())?.count ?? 0,
        lastEntryAt: entries.get(u._id.toString())?.last ?? null,
      })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  /** Suspending a user immediately revokes all of their sessions. */
  async setUserStatus(adminId: Id, targetId: Id, status: "active" | "suspended") {
    if (adminId.equals(targetId)) {
      throw new ForbiddenError("You cannot change your own account status", "SELF_STATUS_CHANGE");
    }
    const target = await User.findById(targetId).select("systemRole status email");
    if (!target) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    if (target.systemRole === "SUPER_ADMIN") {
      throw new ForbiddenError("Super Admin accounts cannot be suspended from the UI", "PROTECTED_ACCOUNT");
    }

    target.status = status;
    await target.save();

    let revokedSessions = 0;
    if (status === "suspended") {
      const result = await Session.updateMany(
        { userId: targetId, isRevoked: false },
        { $set: { isRevoked: true, revokedReason: "USER_SUSPENDED", revokedAt: new Date() } }
      );
      revokedSessions = result.modifiedCount;
    }

    await AuditLog.create({
      actorId: adminId,
      action: status === "suspended" ? "USER_SUSPENDED" : "USER_REACTIVATED",
      targetType: "USER",
      targetId,
      metadata: { revokedSessions },
    });

    return { id: targetId.toString(), status, revokedSessions };
  }

  /** Grants or removes Super Admin. The last Super Admin cannot be demoted, and nobody can demote themselves. */
  async setUserRole(adminId: Id, targetId: Id, role: SystemRole) {
    if (adminId.equals(targetId)) throw new ForbiddenError("You cannot change your own role", "SELF_ROLE_CHANGE");
    const target = await User.findById(targetId).select("systemRole status");
    if (!target) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    if (target.systemRole === role) return { id: targetId.toString(), systemRole: role };
    if (role === "USER" && (await User.countDocuments({ systemRole: "SUPER_ADMIN" })) <= 1) {
      throw new ForbiddenError("At least one Super Admin must remain", "LAST_SUPER_ADMIN");
    }
    target.systemRole = role;
    await target.save();
    // A demoted admin must sign in again so no session keeps admin access.
    if (role === "USER") await this.revokeAll(targetId, "ROLE_CHANGED");
    await AuditLog.create({ actorId: adminId, action: role === "SUPER_ADMIN" ? "USER_PROMOTED" : "USER_DEMOTED", targetType: "USER", targetId, metadata: { role } });
    return { id: targetId.toString(), systemRole: role };
  }

  /** Signs a user out everywhere. */
  async revokeSessions(adminId: Id, targetId: Id) {
    if (!(await User.exists({ _id: targetId }))) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    const revokedSessions = await this.revokeAll(targetId, "ADMIN_REVOKED");
    await AuditLog.create({ actorId: adminId, action: "USER_SESSIONS_REVOKED", targetType: "USER", targetId, metadata: { revokedSessions } });
    return { id: targetId.toString(), revokedSessions };
  }

  private async revokeAll(userId: Id, reason: string): Promise<number> {
    const result = await Session.updateMany({ userId, isRevoked: false }, { $set: { isRevoked: true, revokedReason: reason, revokedAt: new Date() } });
    return result.modifiedCount;
  }
}

export const adminService = new AdminService();
