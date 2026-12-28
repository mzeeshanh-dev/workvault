import "server-only";
import mongoose from "mongoose";
import { User } from "@/infrastructure/database/models/User";
import { Session } from "@/infrastructure/database/models/Session";
import { Workspace } from "@/infrastructure/database/models/Workspace";
import { WorkspaceMember } from "@/infrastructure/database/models/WorkspaceMember";
import { Project } from "@/infrastructure/database/models/Project";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { File } from "@/infrastructure/database/models/File";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { GroqUsageEvent } from "@/infrastructure/database/models/GroqUsageEvent";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { PageView } from "@/infrastructure/database/models/PageView";
import { SystemLog } from "@/infrastructure/database/models/SystemLog";
import { NotFoundError } from "@/lib/errors";
import { addDays, localDateString } from "@/lib/time/timezone";
import { containsRegex } from "@/lib/validation";

type Id = mongoose.Types.ObjectId;

export interface DailyPoint {
  date: string;
  value: number;
}

export interface PageOptions {
  page?: number;
  limit?: number;
}

/** A labelled count, sorted descending in every list below. */
export interface Count {
  key: string;
  count: number;
}

const DAY_MS = 86_400_000;

function clampDays(days: number | undefined, fallback = 30): number {
  return Math.min(Math.max(Math.trunc(days ?? fallback), 1), 365);
}

function pageArgs(options: PageOptions) {
  const page = Math.max(1, options.page ?? 1);
  const limit = Math.min(Math.max(1, options.limit ?? 25), 100);
  return { page, limit, skip: (page - 1) * limit };
}

/** Per-day counts for the last `days` days (in `timeZone`), with zero-filled gaps. */
async function dailySeries(
  model: mongoose.Model<never> | mongoose.Model<unknown>,
  field: string,
  match: Record<string, unknown>,
  days: number,
  timeZone: string,
  sum?: string
): Promise<DailyPoint[]> {
  const since = new Date(Date.now() - days * DAY_MS);
  const rows = await (model as mongoose.Model<unknown>).aggregate<{ _id: string; value: number }>([
    { $match: { ...match, [field]: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: `$${field}`, timezone: timeZone } }, value: { $sum: sum ? `$${sum}` : 1 } } },
  ]);
  return fillDays(rows.map((r) => ({ date: r._id, value: r.value })), days, timeZone);
}

export function fillDays(points: DailyPoint[], days: number, timeZone: string, now = new Date()): DailyPoint[] {
  const byDate = new Map(points.map((p) => [p.date, p.value]));
  const today = localDateString(now, timeZone);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1);
    return { date, value: byDate.get(date) ?? 0 };
  });
}

/** A field's top values within a match, as `{ key, count }`. */
async function topValues(model: mongoose.Model<unknown>, match: Record<string, unknown>, field: string, limit = 10): Promise<Count[]> {
  const rows = await model.aggregate<{ _id: string | null; count: number }>([
    { $match: match },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ key: r._id ?? "(none)", count: r.count }));
}

/**
 * Read-only platform analytics for Super Admins. Everything here is metadata (counts, dates,
 * actions, paths): no progress text, note content, file content or API keys are returned.
 */
export class AdminAnalyticsService {
  async overview(timeZone = "UTC", daysArg?: number) {
    const days = clampDays(daysArg);
    const now = Date.now();
    const d7 = new Date(now - 7 * DAY_MS);
    const d30 = new Date(now - 30 * DAY_MS);
    const since = new Date(now - days * DAY_MS);

    const [users, suspended, superAdmins, signups7, signups30, active7, active30, workspaces, projects, entries, notes, files, keys, ai, pageViews, visitors, errors24h] =
      await Promise.all([
        User.countDocuments(),
        User.countDocuments({ status: "suspended" }),
        User.countDocuments({ systemRole: "SUPER_ADMIN" }),
        User.countDocuments({ createdAt: { $gte: d7 } }),
        User.countDocuments({ createdAt: { $gte: d30 } }),
        User.countDocuments({ lastLoginAt: { $gte: d7 } }),
        User.countDocuments({ lastLoginAt: { $gte: d30 } }),
        Workspace.countDocuments(),
        Project.countDocuments(),
        ProgressEntry.countDocuments(),
        ProjectDocument.countDocuments(),
        File.aggregate<{ count: number; bytes: number }>([{ $match: { lifecycle: "active", status: "ready" } }, { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: "$fileSize" } } }]),
        GroqCredential.countDocuments(),
        GroqUsageEvent.aggregate<{ calls: number; tokens: number; failures: number }>([
          { $match: { timestamp: { $gte: since } } },
          { $group: { _id: null, calls: { $sum: 1 }, tokens: { $sum: "$totalTokens" }, failures: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } } } },
        ]),
        PageView.countDocuments({ createdAt: { $gte: since } }),
        PageView.distinct("sessionId", { createdAt: { $gte: since } }).then((v) => v.length),
        SystemLog.countDocuments({ level: "error", createdAt: { $gte: new Date(now - DAY_MS) } }),
      ]);

    const [signupSeries, entrySeries, viewSeries, aiSeries, recentSignups] = await Promise.all([
      dailySeries(User as never, "createdAt", {}, days, timeZone),
      dailySeries(ProgressEntry as never, "createdAt", {}, days, timeZone),
      dailySeries(PageView as never, "createdAt", {}, days, timeZone),
      dailySeries(GroqUsageEvent as never, "timestamp", {}, days, timeZone),
      User.find().select("name email createdAt systemRole status").sort({ createdAt: -1 }).limit(6).lean(),
    ]);

    return {
      days,
      totals: {
        users,
        suspended,
        superAdmins,
        signups7,
        signups30,
        active7,
        active30,
        workspaces,
        projects,
        entries,
        notes,
        files: files[0]?.count ?? 0,
        storageBytes: files[0]?.bytes ?? 0,
        groqKeys: keys,
        aiCalls: ai[0]?.calls ?? 0,
        aiTokens: ai[0]?.tokens ?? 0,
        aiFailures: ai[0]?.failures ?? 0,
        pageViews,
        visitors,
        errors24h,
      },
      series: { signups: signupSeries, entries: entrySeries, pageViews: viewSeries, aiCalls: aiSeries },
      recentSignups: recentSignups.map((u) => ({ id: u._id.toString(), name: u.name, email: u.email, createdAt: u.createdAt, systemRole: u.systemRole, status: u.status })),
    };
  }

  async traffic(timeZone = "UTC", daysArg?: number) {
    const days = clampDays(daysArg);
    const match = { createdAt: { $gte: new Date(Date.now() - days * DAY_MS) } };
    const [views, visitorsByDay, topPages, referrers, devices, browsers, countries, signedIn, total, sessions] = await Promise.all([
      dailySeries(PageView as never, "createdAt", {}, days, timeZone),
      PageView.aggregate<{ _id: string; value: number }>([
        { $match: match },
        { $group: { _id: { d: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: timeZone } }, s: "$sessionId" } } },
        { $group: { _id: "$_id.d", value: { $sum: 1 } } },
      ]),
      topValues(PageView as never, match, "path", 12),
      topValues(PageView as never, { ...match, referrerHost: { $exists: true } }, "referrerHost", 8),
      topValues(PageView as never, match, "device", 4),
      topValues(PageView as never, match, "browser", 6),
      topValues(PageView as never, { ...match, country: { $exists: true } }, "country", 8),
      PageView.countDocuments({ ...match, userId: { $exists: true } }),
      PageView.countDocuments(match),
      PageView.distinct("sessionId", match).then((v) => v.length),
    ]);
    return {
      days,
      totals: { views: total, visitors: sessions, signedInShare: total ? Math.round((signedIn / total) * 100) : 0, viewsPerVisit: sessions ? Math.round((total / sessions) * 10) / 10 : 0 },
      series: { views, visitors: fillDays(visitorsByDay.map((r) => ({ date: r._id, value: r.value })), days, timeZone) },
      topPages,
      referrers,
      devices,
      browsers,
      countries,
    };
  }

  async aiUsage(timeZone = "UTC", daysArg?: number) {
    const days = clampDays(daysArg);
    const match = { timestamp: { $gte: new Date(Date.now() - days * DAY_MS) } };
    const [calls, tokens, failures, byPurpose, byModel, byOutcome, topUsers, latency] = await Promise.all([
      dailySeries(GroqUsageEvent as never, "timestamp", {}, days, timeZone),
      dailySeries(GroqUsageEvent as never, "timestamp", {}, days, timeZone, "totalTokens"),
      dailySeries(GroqUsageEvent as never, "timestamp", { outcome: { $ne: "success" } }, days, timeZone),
      topValues(GroqUsageEvent as never, match, "purpose", 12),
      topValues(GroqUsageEvent as never, match, "aiModel", 8),
      topValues(GroqUsageEvent as never, match, "outcome", 8),
      GroqUsageEvent.aggregate<{ _id: Id; calls: number; tokens: number }>([
        { $match: match },
        { $group: { _id: "$userId", calls: { $sum: 1 }, tokens: { $sum: "$totalTokens" } } },
        { $sort: { tokens: -1 } },
        { $limit: 8 },
      ]),
      GroqUsageEvent.aggregate<{ avg: number; max: number }>([{ $match: { ...match, outcome: "success" } }, { $group: { _id: null, avg: { $avg: "$durationMs" }, max: { $max: "$durationMs" } } }]),
    ]);
    const people = new Map((await User.find({ _id: { $in: topUsers.map((u) => u._id) } }).select("name email").lean()).map((u) => [u._id.toString(), u]));
    const sum = (s: DailyPoint[]) => s.reduce((n, p) => n + p.value, 0);
    return {
      days,
      totals: { calls: sum(calls), tokens: sum(tokens), failures: sum(failures), avgLatencyMs: Math.round(latency[0]?.avg ?? 0) },
      series: { calls, tokens, failures },
      byPurpose,
      byModel,
      byOutcome,
      topUsers: topUsers.map((u) => ({ id: u._id.toString(), name: people.get(u._id.toString())?.name ?? "Deleted user", email: people.get(u._id.toString())?.email ?? "", calls: u.calls, tokens: u.tokens })),
    };
  }

  /** The platform audit trail (logins, sign-ups, creations, deletions, admin actions). */
  async activity(options: PageOptions & { action?: string; userId?: string; q?: string } = {}) {
    const { page, limit, skip } = pageArgs(options);
    const query: Record<string, unknown> = {};
    if (options.action) query.action = options.action;
    if (options.userId && mongoose.Types.ObjectId.isValid(options.userId)) query.actorId = new mongoose.Types.ObjectId(options.userId);
    if (options.q?.trim()) query.$or = [{ actorEmail: containsRegex(options.q) }, { action: containsRegex(options.q) }];
    const [rows, total, actions] = await Promise.all([
      AuditLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLog.countDocuments(query),
      AuditLog.distinct("action"),
    ]);
    const actors = new Map(
      (await User.find({ _id: { $in: rows.flatMap((r) => (r.actorId ? [r.actorId] : [])) } }).select("name email").lean()).map((u) => [u._id.toString(), u])
    );
    return {
      data: rows.map((r) => ({
        id: r._id.toString(),
        action: r.action,
        targetType: r.targetType,
        actorId: r.actorId?.toString() ?? null,
        actorName: r.actorId ? actors.get(r.actorId.toString())?.name ?? null : null,
        actorEmail: r.actorEmail ?? (r.actorId ? actors.get(r.actorId.toString())?.email ?? null : null),
        ipAddress: r.ipAddress ?? null,
        // Only counts and flags from metadata; never content.
        metadata: summariseMetadata(r.metadata),
        createdAt: r.createdAt,
      })),
      actions: (actions as string[]).sort(),
      pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  async logs(options: PageOptions & { level?: "warn" | "error"; q?: string } = {}) {
    const { page, limit, skip } = pageArgs(options);
    const query: Record<string, unknown> = {};
    if (options.level) query.level = options.level;
    if (options.q?.trim()) query.$or = [{ message: containsRegex(options.q) }, { errorMessage: containsRegex(options.q) }, { path: containsRegex(options.q) }, { errorCode: containsRegex(options.q) }];
    const [rows, total, errors24h, warnings24h] = await Promise.all([
      SystemLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      SystemLog.countDocuments(query),
      SystemLog.countDocuments({ level: "error", createdAt: { $gte: new Date(Date.now() - DAY_MS) } }),
      SystemLog.countDocuments({ level: "warn", createdAt: { $gte: new Date(Date.now() - DAY_MS) } }),
    ]);
    return {
      data: rows.map((r) => ({
        id: r._id.toString(),
        level: r.level,
        message: r.message,
        requestId: r.requestId ?? null,
        path: r.path ?? null,
        errorName: r.errorName ?? null,
        errorMessage: r.errorMessage ?? null,
        errorCode: r.errorCode ?? null,
        createdAt: r.createdAt,
      })),
      summary: { errors24h, warnings24h },
      pagination: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  /** One account's profile, usage counts, sessions and recent activity (metadata only). */
  async userDetail(userId: Id, timeZone = "UTC") {
    const user = await User.findById(userId).select("name email systemRole status timezone lastLoginAt createdAt failedLoginAttempts lockoutUntil").lean();
    if (!user) throw new NotFoundError("User not found", "USER_NOT_FOUND");
    const now = new Date();
    const [memberships, projects, entries, notes, files, keys, ai, sessions, activity, entrySeries, lastEntry] = await Promise.all([
      WorkspaceMember.find({ userId }).select("workspaceId role").lean(),
      Project.countDocuments({ createdBy: userId }),
      ProgressEntry.countDocuments({ createdBy: userId }),
      ProjectDocument.countDocuments({ createdBy: userId }),
      File.aggregate<{ count: number; bytes: number }>([{ $match: { ownerId: userId, lifecycle: "active" } }, { $group: { _id: null, count: { $sum: 1 }, bytes: { $sum: "$fileSize" } } }]),
      GroqCredential.find({ userId }).select("label isActive isValid connectionStatus preferredModel lastUsedAt").lean(),
      GroqUsageEvent.aggregate<{ calls: number; tokens: number; failures: number }>([
        { $match: { userId, timestamp: { $gte: new Date(now.getTime() - 30 * DAY_MS) } } },
        { $group: { _id: null, calls: { $sum: 1 }, tokens: { $sum: "$totalTokens" }, failures: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } } } },
      ]),
      Session.find({ userId, isRevoked: false, expiresAt: { $gt: now } }).select("userAgent ipAddress lastUsedAt createdAt").sort({ lastUsedAt: -1 }).limit(20).lean(),
      AuditLog.find({ actorId: userId }).sort({ createdAt: -1 }).limit(25).lean(),
      dailySeries(ProgressEntry as never, "createdAt", { createdBy: userId }, 30, timeZone),
      ProgressEntry.findOne({ createdBy: userId }).sort({ createdAt: -1 }).select("createdAt").lean(),
    ]);
    const workspaces = new Map((await Workspace.find({ _id: { $in: memberships.map((m) => m.workspaceId) } }).select("name isPersonal").lean()).map((w) => [w._id.toString(), w]));
    return {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        systemRole: user.systemRole,
        status: user.status,
        timezone: user.timezone,
        lastLoginAt: user.lastLoginAt ?? null,
        lastEntryAt: lastEntry?.createdAt ?? null,
        createdAt: user.createdAt,
        lockedUntil: user.lockoutUntil && user.lockoutUntil > now ? user.lockoutUntil : null,
      },
      workspaces: memberships.map((m) => ({ id: m.workspaceId.toString(), name: workspaces.get(m.workspaceId.toString())?.name ?? "—", role: m.role, personal: !!workspaces.get(m.workspaceId.toString())?.isPersonal })),
      counts: { projects, entries, notes, files: files[0]?.count ?? 0, storageBytes: files[0]?.bytes ?? 0, groqKeys: keys.length },
      groqKeys: keys.map((k) => ({ label: k.label, isActive: k.isActive, isValid: k.isValid, status: k.connectionStatus, model: k.preferredModel, lastUsedAt: k.lastUsedAt ?? null })),
      ai30d: { calls: ai[0]?.calls ?? 0, tokens: ai[0]?.tokens ?? 0, failures: ai[0]?.failures ?? 0 },
      sessions: sessions.map((s) => ({ id: s._id.toString(), userAgent: s.userAgent ?? null, ipAddress: s.ipAddress ?? null, lastUsedAt: s.lastUsedAt, createdAt: s.createdAt })),
      activity: activity.map((a) => ({ id: a._id.toString(), action: a.action, targetType: a.targetType, metadata: summariseMetadata(a.metadata), createdAt: a.createdAt })),
      entrySeries,
    };
  }
}

/** Keeps only numbers, booleans and short identifiers from audit metadata (names of things, not content). */
export function summariseMetadata(metadata: Record<string, unknown> | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!metadata) return out;
  for (const [k, v] of Object.entries(metadata)) {
    if (typeof v === "number" || typeof v === "boolean") out[k] = v;
    else if (typeof v === "string" && v.length <= 80 && /^(name|projectName|status|filename|role|reason|fields?|title)$/i.test(k)) out[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string") && k === "fields") out[k] = v.join(", ").slice(0, 80);
  }
  return out;
}

export const adminAnalyticsService = new AdminAnalyticsService();
