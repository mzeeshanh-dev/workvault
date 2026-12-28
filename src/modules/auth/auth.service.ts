import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { User, SystemRole } from "@/infrastructure/database/models/User";
import { Session, RETIRED_TOKEN_HISTORY } from "@/infrastructure/database/models/Session";
import { Workspace } from "@/infrastructure/database/models/Workspace";
import { WorkspaceMember, WorkspaceRole } from "@/infrastructure/database/models/WorkspaceMember";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { hashPassword, verifyPassword } from "@/lib/security/password";
import {
  signAccessToken,
  generateOpaqueRefreshToken,
  hashRefreshToken,
  REFRESH_TOKEN_TTL_SECONDS,
} from "@/lib/security/tokens";
import { encrypt, decrypt } from "@/lib/crypto/encryption";
import { UnauthorizedError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { slugify } from "@/lib/utils";

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  workspaceName?: string;
  timezone?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface LoginInput {
  email: string;
  password: string;
  timezone?: string;
  userAgent?: string;
  ipAddress?: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

export interface AuthTokens extends TokenPair {
  user: {
    id: string;
    email: string;
    name: string;
    systemRole: SystemRole;
    activeWorkspaceId: string;
  };
  workspace: {
    id: string;
    name: string;
    slug: string;
    role: WorkspaceRole;
  } | null;
}

export interface SessionSummary {
  id: string;
  userAgent?: string;
  ipAddress?: string;
  createdAt: Date;
  lastUsedAt: Date;
  current: boolean;
}

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
/** Window in which a just-rotated refresh token still returns the same replacement (parallel tabs/requests). */
export const REFRESH_GRACE_SECONDS = 15;

let dummyHashPromise: Promise<string> | null = null;
/** A real hash used to equalize timing when the email does not exist. */
function getDummyHash(): Promise<string> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(crypto.randomBytes(16).toString("hex"));
  return dummyHashPromise;
}

export class AuthService {
  /**
   * Registers a user, creates their personal workspace (as WORKSPACE_OWNER) and opens a session.
   */
  async register(input: RegisterInput): Promise<AuthTokens> {
    const email = input.email.toLowerCase().trim();

    const existingUser = await User.exists({ email });
    if (existingUser) {
      throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
    }

    const passwordHash = await hashPassword(input.password);

    const { user, workspace } = await this.createAccount(input, email, passwordHash);

    const tokens = await this.createSession({
      userId: user._id,
      email: user.email,
      role: "WORKSPACE_OWNER",
      activeWorkspaceId: workspace._id.toString(),
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
    });

    await AuditLog.create({
      actorId: user._id,
      actorEmail: user.email,
      action: "USER_REGISTERED",
      targetType: "USER",
      targetId: user._id,
      workspaceId: workspace._id,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    logger.info("User registered", { userId: user._id.toString() });

    return {
      ...tokens,
      user: {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        systemRole: user.systemRole,
        activeWorkspaceId: workspace._id.toString(),
      },
      workspace: {
        id: workspace._id.toString(),
        name: workspace.name,
        slug: workspace.slug,
        role: "WORKSPACE_OWNER",
      },
    };
  }

  /**
   * Creates the user with their personal workspace. If a later step fails, the earlier records are
   * removed: a user without a workspace could sign in but never use the app.
   */
  private async createAccount(input: RegisterInput, email: string, passwordHash: string) {
    let user;
    try {
      user = await User.create({
        email,
        name: input.name.trim(),
        passwordHash,
        systemRole: "USER", // Public registration never grants SUPER_ADMIN
        status: "active",
        timezone: input.timezone || "UTC",
      });
    } catch (err) {
      // Two sign-ups with the same address at once: the unique index rejects the second.
      if ((err as { code?: number }).code === 11000) throw new ConflictError("An account with this email already exists", "EMAIL_EXISTS");
      throw err;
    }

    try {
      const wsName = input.workspaceName?.trim() || `${input.name.trim()}'s Workspace`;
      const baseSlug = slugify(wsName) || "workspace";
      const wsSlug = (await Workspace.exists({ slug: baseSlug }))
        ? `${baseSlug}-${crypto.randomBytes(3).toString("hex")}`
        : baseSlug;

      const workspace = await Workspace.create({
        name: wsName,
        slug: wsSlug,
        ownerId: user._id,
        isPersonal: true,
        settings: { allowMemberInvites: true, defaultRole: "MEMBER" },
      });

      await WorkspaceMember.create({
        workspaceId: workspace._id,
        userId: user._id,
        role: "WORKSPACE_OWNER",
        joinedAt: new Date(),
      });

      user.activeWorkspaceId = workspace._id;
      await user.save();

      return { user, workspace };
    } catch (err) {
      await Promise.allSettled([
        WorkspaceMember.deleteMany({ userId: user._id }),
        Workspace.deleteMany({ ownerId: user._id }),
        User.deleteOne({ _id: user._id }),
      ]);
      throw err;
    }
  }

  /**
   * Verifies credentials, enforces lockout and suspension, and opens a new session.
   */
  async login(input: LoginInput): Promise<AuthTokens> {
    const email = input.email.toLowerCase().trim();
    const user = await User.findOne({ email });

    if (!user) {
      // Spend the same time as a real verification so response timing does not reveal registered emails.
      await verifyPassword(input.password, await getDummyHash());
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    if (user.lockoutUntil && user.lockoutUntil > new Date()) {
      const waitMin = Math.ceil((user.lockoutUntil.getTime() - Date.now()) / 60000);
      throw new ForbiddenError(
        `Account temporarily locked due to multiple failed login attempts. Try again in ${waitMin} minute(s).`,
        "ACCOUNT_LOCKED"
      );
    }

    const isValidPassword = await verifyPassword(input.password, user.passwordHash);
    if (!isValidPassword) {
      const counted = await User.findOneAndUpdate(
        { _id: user._id },
        { $inc: { failedLoginAttempts: 1 } },
        { returnDocument: "after", projection: { failedLoginAttempts: 1 } }
      ).lean();
      const attempts = counted?.failedLoginAttempts ?? 1;
      if (attempts >= MAX_FAILED_ATTEMPTS) {
        await User.updateOne({ _id: user._id }, { $set: { lockoutUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000), failedLoginAttempts: 0 } });
        logger.warn("Account locked after failed logins", { userId: user._id.toString() });
      }
      await AuditLog.create({
        actorId: user._id,
        actorEmail: user.email,
        action: attempts >= MAX_FAILED_ATTEMPTS ? "USER_LOCKED_OUT" : "USER_LOGIN_FAILED",
        targetType: "USER",
        targetId: user._id,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
        metadata: { attempts },
      });
      throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
    }

    // Suspension is checked after the password so the response does not reveal account state to guessers.
    if (user.status === "suspended") {
      throw new ForbiddenError("Account is suspended. Please contact an administrator.", "ACCOUNT_SUSPENDED");
    }

    // Resolve the active workspace, falling back to the user's first membership.
    let workspaceMember = user.activeWorkspaceId
      ? await WorkspaceMember.findOne({ workspaceId: user.activeWorkspaceId, userId: user._id }).lean()
      : null;
    if (!workspaceMember) {
      workspaceMember = await WorkspaceMember.findOne({ userId: user._id }).sort({ createdAt: 1 }).lean();
    }
    const activeWorkspaceId = workspaceMember?.workspaceId;

    await User.updateOne(
      { _id: user._id },
      {
        $set: { failedLoginAttempts: 0, lastLoginAt: new Date(), activeWorkspaceId, ...(input.timezone ? { timezone: input.timezone } : {}) },
        $unset: { lockoutUntil: 1 },
      }
    );

    const workspace = activeWorkspaceId ? await Workspace.findById(activeWorkspaceId).select("name slug").lean() : null;
    const role: WorkspaceRole = workspaceMember?.role ?? "VIEWER";

    const tokens = await this.createSession({
      userId: user._id,
      email: user.email,
      role,
      activeWorkspaceId: activeWorkspaceId?.toString(),
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
    });

    await AuditLog.create({
      actorId: user._id,
      actorEmail: user.email,
      action: "USER_LOGGED_IN",
      targetType: "USER",
      targetId: user._id,
      workspaceId: activeWorkspaceId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    });

    return {
      ...tokens,
      user: {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        systemRole: user.systemRole,
        activeWorkspaceId: activeWorkspaceId?.toString() ?? "",
      },
      workspace: workspace
        ? { id: workspace._id.toString(), name: workspace.name, slug: workspace.slug, role }
        : null,
    };
  }

  /**
   * Rotates a refresh token.
   *
   * 1. The swap from the presented token to a new one is a single conditional `findOneAndUpdate`
   *    (precondition: the presented hash is still current), so two concurrent rotations can never
   *    both succeed.
   * 2. A request that loses that race within the 15 s grace window receives the same replacement
   *    pair the winner produced (stored encrypted), so parallel tabs stay logged in.
   * 3. Presenting any retired token outside that window is treated as theft and revokes the session.
   */
  async rotateRefreshToken(
    rawRefreshToken: string,
    metadata?: { userAgent?: string; ipAddress?: string }
  ): Promise<TokenPair> {
    if (!rawRefreshToken) {
      throw new UnauthorizedError("Refresh token missing", "MISSING_REFRESH_TOKEN");
    }

    const tokenHash = hashRefreshToken(rawRefreshToken);
    const now = new Date();

    const session = await Session.findOne({ refreshTokenHash: tokenHash }).lean();

    if (session && !session.isRevoked) {
      if (session.expiresAt <= now) {
        await Session.updateOne(
          { _id: session._id },
          { $set: { isRevoked: true, revokedReason: "SESSION_EXPIRED", revokedAt: now } }
        );
        throw new UnauthorizedError("Refresh token expired", "REFRESH_TOKEN_EXPIRED");
      }

      const user = await User.findById(session.userId).select("email status activeWorkspaceId").lean();
      if (!user || user.status === "suspended") {
        await Session.updateOne(
          { _id: session._id },
          { $set: { isRevoked: true, revokedReason: "USER_SUSPENDED", revokedAt: now } }
        );
        throw new ForbiddenError("Account suspended or deleted", "ACCOUNT_SUSPENDED");
      }

      const member = user.activeWorkspaceId
        ? await WorkspaceMember.findOne({ workspaceId: user.activeWorkspaceId, userId: user._id }).select("role").lean()
        : null;

      const newRefreshToken = generateOpaqueRefreshToken();
      const accessToken = await signAccessToken({
        userId: user._id.toString(),
        sessionId: session._id.toString(),
        role: member?.role ?? "VIEWER",
        email: user.email,
        activeWorkspaceId: user.activeWorkspaceId?.toString(),
      });
      const pair: TokenPair = { accessToken, refreshToken: newRefreshToken };

      const rotated = await Session.findOneAndUpdate(
        { _id: session._id, refreshTokenHash: tokenHash, isRevoked: false },
        {
          $set: {
            refreshTokenHash: hashRefreshToken(newRefreshToken),
            prevRefreshTokenHash: tokenHash,
            replacementEncrypted: JSON.stringify(encrypt(JSON.stringify(pair))),
            graceExpiresAt: new Date(now.getTime() + REFRESH_GRACE_SECONDS * 1000),
            lastUsedAt: now,
            ...(metadata?.userAgent ? { userAgent: metadata.userAgent } : {}),
            ...(metadata?.ipAddress ? { ipAddress: metadata.ipAddress } : {}),
          },
          $push: { retiredTokenHashes: { $each: [tokenHash], $slice: -RETIRED_TOKEN_HISTORY } },
          $inc: { rotationCount: 1 },
        },
        { returnDocument: "after", projection: { _id: 1 } }
      );

      if (rotated) {
        return pair;
      }
      // Lost the race to a concurrent rotation of the same token — fall through to the grace path.
    }

    return this.resolveRetiredToken(tokenHash, now);
  }

  /** Handles a refresh token that is no longer current: grace-window replay or theft detection. */
  private async resolveRetiredToken(tokenHash: string, now: Date): Promise<TokenPair> {
    const graceSession = await Session.findOne({ prevRefreshTokenHash: tokenHash, isRevoked: false })
      .select("graceExpiresAt replacementEncrypted")
      .lean();

    if (graceSession?.graceExpiresAt && graceSession.graceExpiresAt > now && graceSession.replacementEncrypted) {
      const replacement = JSON.parse(decrypt(JSON.parse(graceSession.replacementEncrypted))) as TokenPair;
      return replacement;
    }

    const compromised = await Session.findOne({ retiredTokenHashes: tokenHash }).select("_id tokenFamilyId isRevoked").lean();
    if (compromised) {
      if (!compromised.isRevoked) {
        logger.warn("Refresh token reuse detected; revoking session family", {
          sessionId: compromised._id.toString(),
        });
        await Session.updateMany(
          { tokenFamilyId: compromised.tokenFamilyId, isRevoked: false },
          { $set: { isRevoked: true, revokedReason: "REFRESH_TOKEN_REUSE_DETECTED", revokedAt: now } }
        );
      }
      throw new UnauthorizedError("Refresh token was reused. The session has been revoked.", "TOKEN_COMPROMISED");
    }

    throw new UnauthorizedError("Invalid or expired refresh token", "INVALID_REFRESH_TOKEN");
  }

  /**
   * Revokes the caller's session. Accepts either the session id (from a valid access token)
   * or the raw refresh token, so logout still works after the access token has expired.
   */
  async logout(params: { sessionId?: string; refreshToken?: string }): Promise<void> {
    const filters: Record<string, unknown>[] = [];
    if (params.sessionId && mongoose.Types.ObjectId.isValid(params.sessionId)) {
      filters.push({ _id: new mongoose.Types.ObjectId(params.sessionId) });
    }
    if (params.refreshToken) {
      const hash = hashRefreshToken(params.refreshToken);
      filters.push({ refreshTokenHash: hash }, { prevRefreshTokenHash: hash });
    }
    if (filters.length === 0) return;

    await Session.updateMany(
      { $or: filters, isRevoked: false },
      { $set: { isRevoked: true, revokedReason: "USER_LOGOUT", revokedAt: new Date() } }
    );
  }

  async listSessions(userId: mongoose.Types.ObjectId, currentSessionId: string): Promise<SessionSummary[]> {
    const sessions = await Session.find({ userId, isRevoked: false, expiresAt: { $gt: new Date() } })
      .select("userAgent ipAddress createdAt lastUsedAt")
      .sort({ lastUsedAt: -1 })
      .limit(50)
      .lean();

    return sessions.map((s) => ({
      id: s._id.toString(),
      userAgent: s.userAgent,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      current: s._id.toString() === currentSessionId,
    }));
  }

  async revokeSession(userId: mongoose.Types.ObjectId, sessionId: mongoose.Types.ObjectId): Promise<void> {
    const result = await Session.updateOne(
      { _id: sessionId, userId, isRevoked: false },
      { $set: { isRevoked: true, revokedReason: "USER_REVOKED", revokedAt: new Date() } }
    );
    if (result.matchedCount === 0) {
      throw new NotFoundError("Session not found", "SESSION_NOT_FOUND");
    }
  }

  async revokeOtherSessions(userId: mongoose.Types.ObjectId, currentSessionId: string): Promise<number> {
    const result = await Session.updateMany(
      { userId, isRevoked: false, _id: { $ne: new mongoose.Types.ObjectId(currentSessionId) } },
      { $set: { isRevoked: true, revokedReason: "USER_REVOKED", revokedAt: new Date() } }
    );
    return result.modifiedCount;
  }

  private async createSession(params: {
    userId: mongoose.Types.ObjectId;
    email: string;
    role: string;
    activeWorkspaceId?: string;
    userAgent?: string;
    ipAddress?: string;
  }): Promise<TokenPair> {
    const rawRefreshToken = generateOpaqueRefreshToken();

    const session = await Session.create({
      userId: params.userId,
      tokenFamilyId: crypto.randomUUID(),
      refreshTokenHash: hashRefreshToken(rawRefreshToken),
      userAgent: params.userAgent?.slice(0, 300),
      ipAddress: params.ipAddress,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
      lastUsedAt: new Date(),
    });

    const accessToken = await signAccessToken({
      userId: params.userId.toString(),
      sessionId: session._id.toString(),
      role: params.role,
      email: params.email,
      activeWorkspaceId: params.activeWorkspaceId,
    });

    return { accessToken, refreshToken: rawRefreshToken };
  }
}

export const authService = new AuthService();
