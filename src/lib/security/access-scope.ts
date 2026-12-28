import type mongoose from "mongoose";
import type { WorkspaceRole } from "@/infrastructure/database/models/WorkspaceMember";
import type { AuthContext } from "@/lib/security/auth-context";
import { ForbiddenError } from "@/lib/errors";

type Id = mongoose.Types.ObjectId;

/**
 * The server-derived identity every tenant-scoped service works with. It is built only from
 * the authenticated session (never from request parameters), so a client cannot widen it.
 */
export interface AccessScope {
  userId: Id;
  workspaceId: Id;
  role: WorkspaceRole;
  /** OWNER / ADMIN / MEMBER (everyone but VIEWER). */
  canWrite: boolean;
  /** OWNER / ADMIN: may modify content created by other members. */
  canManageAll: boolean;
}

export function scopeFrom(auth: AuthContext): AccessScope {
  const canManageAll = auth.workspaceRole === "WORKSPACE_OWNER" || auth.workspaceRole === "WORKSPACE_ADMIN";
  return {
    userId: auth.userObjectId,
    workspaceId: auth.workspaceObjectId,
    role: auth.workspaceRole,
    canWrite: auth.workspaceRole !== "VIEWER",
    canManageAll,
  };
}

/** Members may change their own records; owners/admins may change anyone's. Viewers change nothing. */
export function assertCanModify(scope: AccessScope, ownerId: Id, what = "this record"): void {
  if (!scope.canWrite) throw new ForbiddenError("Read-only access: Viewer role cannot modify resources", "WORKSPACE_MEMBER_REQUIRED");
  if (!scope.canManageAll && !ownerId.equals(scope.userId)) {
    throw new ForbiddenError(`Only the author or a workspace admin can modify ${what}`, "NOT_RECORD_OWNER");
  }
}
