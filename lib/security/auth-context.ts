import "server-only";
import { NextRequest } from "next/server";
import mongoose from "mongoose";
import { verifyAccessToken, COOKIE_NAMES } from "@/lib/security/tokens";
import { User } from "@/infrastructure/database/models/User";
import { Session } from "@/infrastructure/database/models/Session";
import { WorkspaceMember, WorkspaceRole } from "@/infrastructure/database/models/WorkspaceMember";
import { Project, IProject } from "@/infrastructure/database/models/Project";
import { UnauthorizedError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { connectToDatabase } from "@/infrastructure/database/mongodb";
import { toObjectId } from "@/lib/validation";

export interface AuthContext {
  userId: string;
  userObjectId: mongoose.Types.ObjectId;
  sessionId: string;
  email: string;
  name: string;
  systemRole: "SUPER_ADMIN" | "USER";
  activeWorkspaceId: string;
  workspaceObjectId: mongoose.Types.ObjectId;
  workspaceRole: WorkspaceRole;
}

/**
 * Verifies the access token (HttpOnly cookie, or Bearer header for API clients), then
 * re-checks the session, the user and the workspace membership against MongoDB on every
 * request. Middleware is never relied upon for authorization.
 *
 * Super Admins receive no implicit workspace access: they must be members like anyone else.
 */
export async function authenticateRequest(req: NextRequest): Promise<AuthContext> {
  await connectToDatabase();

  let token = req.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;
  if (!token) {
    const authHeader = req.headers.get("authorization");
    if (authHeader?.startsWith("Bearer ")) {
      token = authHeader.substring(7);
    }
  }

  if (!token) {
    throw new UnauthorizedError("Authentication required", "UNAUTHENTICATED");
  }

  const payload = await verifyAccessToken(token);

  if (!payload.userId || !payload.sessionId || !mongoose.Types.ObjectId.isValid(payload.sessionId)) {
    throw new UnauthorizedError("Malformed token payload", "INVALID_TOKEN");
  }

  const [session, user] = await Promise.all([
    Session.findById(payload.sessionId).select("userId isRevoked expiresAt").lean(),
    User.findById(payload.userId).select("email name systemRole status activeWorkspaceId").lean(),
  ]);

  if (!session || session.isRevoked || session.expiresAt <= new Date() || session.userId.toString() !== payload.userId) {
    throw new UnauthorizedError("Session has expired or was revoked. Please log in again.", "SESSION_REVOKED");
  }

  if (!user) {
    throw new UnauthorizedError("Account no longer exists", "SESSION_REVOKED");
  }
  if (user.status === "suspended") {
    throw new ForbiddenError("Account is suspended", "ACCOUNT_SUSPENDED");
  }

  // The database is the source of truth for the active workspace (it may have been switched in another tab).
  const workspaceId = user.activeWorkspaceId?.toString() || payload.activeWorkspaceId;
  if (!workspaceId) {
    throw new ForbiddenError("No active workspace selected", "NO_ACTIVE_WORKSPACE");
  }

  const workspaceObjectId = new mongoose.Types.ObjectId(workspaceId);
  const member = await WorkspaceMember.findOne({ workspaceId: workspaceObjectId, userId: user._id })
    .select("role")
    .lean();

  if (!member) {
    throw new ForbiddenError("You are not a member of the active workspace", "WORKSPACE_ACCESS_DENIED");
  }

  return {
    userId: user._id.toString(),
    userObjectId: user._id,
    sessionId: session._id.toString(),
    email: user.email,
    name: user.name,
    systemRole: user.systemRole,
    activeWorkspaceId: workspaceId,
    workspaceObjectId,
    workspaceRole: member.role,
  };
}

/** Platform administration (user suspension). Grants no access to workspace content. */
export function requireSuperAdmin(ctx: AuthContext): void {
  if (ctx.systemRole !== "SUPER_ADMIN") {
    throw new ForbiddenError("Super Admin privileges required", "SUPER_ADMIN_REQUIRED");
  }
}

/** Workspace owner or admin. */
export function requireWorkspaceAdmin(ctx: AuthContext): void {
  if (ctx.workspaceRole !== "WORKSPACE_OWNER" && ctx.workspaceRole !== "WORKSPACE_ADMIN") {
    throw new ForbiddenError("Workspace administrator privileges required", "WORKSPACE_ADMIN_REQUIRED");
  }
}

/** Any role that may modify content (everyone except VIEWER). */
export function requireWorkspaceMember(ctx: AuthContext): void {
  if (ctx.workspaceRole === "VIEWER") {
    throw new ForbiddenError("Read-only access: Viewer role cannot modify resources", "WORKSPACE_MEMBER_REQUIRED");
  }
}

/**
 * Loads a project only if it belongs to the caller's active workspace.
 * Returns 404 (not 403) so that IDs from other tenants are indistinguishable from missing ones.
 */
export async function verifyProjectAccess(ctx: AuthContext, projectId: string): Promise<IProject> {
  const project = await Project.findOne({
    _id: toObjectId(projectId, "project identifier"),
    workspaceId: ctx.workspaceObjectId,
  });

  if (!project) {
    throw new NotFoundError("Project not found", "PROJECT_NOT_FOUND");
  }

  return project;
}
