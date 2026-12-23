import "server-only";
import mongoose from "mongoose";
import { User } from "@/infrastructure/database/models/User";
import { Session } from "@/infrastructure/database/models/Session";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { ForbiddenError, NotFoundError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";

type Id = mongoose.Types.ObjectId;

/**
 * Platform administration for Super Admins. Deliberately limited to account metadata:
 * it exposes no workspace, project, document, file or credential data.
 */
export class AdminService {
  async listUsers(options: { search?: string; page?: number; limit?: number } = {}) {
    const query: Record<string, unknown> = {};
    if (options.search?.trim()) {
      const regex = containsRegex(options.search);
      query.$or = [{ email: regex }, { name: regex }];
    }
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

    return {
      users: users.map((u) => ({
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        systemRole: u.systemRole,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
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
}

export const adminService = new AdminService();
