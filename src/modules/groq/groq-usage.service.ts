import "server-only";
import { GroqCredential, IGroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { QuotaGroup, IQuotaGroup } from "@/infrastructure/database/models/QuotaGroup";
import { GroqUsageEvent, UsageOutcome } from "@/infrastructure/database/models/GroqUsageEvent";
import { User } from "@/infrastructure/database/models/User";
import { defaultLimitsFor, ModelLimits } from "@/lib/ai/groq-model-limits";
import { dayBounds } from "@/lib/time/timezone";
import { logger } from "@/lib/logger";
import type { ChatCompletion, GroqResponse } from "@/modules/groq/groq-client";
import {
  DimensionUsage,
  EMPTY_WINDOW,
  GroqErrorKind,
  GroupEvaluation,
  UsageWindow,
  classifyGroqError,
  computeDimensions,
  cooldownUntil,
  evaluateGroup,
  remainingBeforeCutoff,
} from "@/modules/groq/quota-policy";
import { toCredentialViews } from "@/modules/groq/groq-credential.view";
import type { Id } from "@/modules/groq/groq.types";

export function outcomeFor(kind: GroqErrorKind): UsageOutcome {
  switch (kind) {
    case "rate_limited":
      return "rate_limited";
    case "invalid_key":
      return "invalid_key";
    case "forbidden":
      return "forbidden";
    case "model_error":
      return "model_error";
    default:
      return "provider_error";
  }
}

/** User-entered limits override the model defaults field by field. */
export function effectiveLimits(group: Pick<IQuotaGroup, "configuredLimits">, model?: string): ModelLimits {
  const d = defaultLimitsFor(model);
  const c = group.configuredLimits ?? {};
  return {
    requestsPerMinute: c.requestsPerMinute || d.requestsPerMinute,
    requestsPerDay: c.requestsPerDay || d.requestsPerDay,
    tokensPerMinute: c.tokensPerMinute || d.tokensPerMinute,
    tokensPerDay: c.tokensPerDay || d.tokensPerDay,
  };
}

const SNAPSHOT_KEYS = [
  "requestsPerDayLimit",
  "requestsPerDayRemaining",
  "requestsPerDayResetAt",
  "tokensPerMinuteLimit",
  "tokensPerMinuteRemaining",
  "tokensPerMinuteResetAt",
] as const;

/**
 * Records every Groq call (token counts as reported by Groq, latency, outcome, attempt number —
 * never keys or prompt content) and evaluates quota groups against the 97% threshold.
 */
export class GroqUsageService {
  async userTimeZone(userId: Id): Promise<string> {
    const user = await User.findById(userId).select("timezone").lean();
    return user?.timezone || "UTC";
  }

  /** Records one completed HTTP call and applies its rate-limit headers to the quota group. */
  async recordAttempt(params: {
    userId: Id;
    credential: IGroqCredential;
    group: IQuotaGroup;
    model: string;
    purpose: string;
    res: GroqResponse<ChatCompletion>;
    attempt: number;
  }): Promise<string> {
    const { userId, credential, group, model, purpose, res, attempt } = params;
    const now = new Date();
    const usage = res.data?.usage;
    const kind = res.ok ? null : classifyGroqError(res.status, res.error?.code);

    const event = await GroqUsageEvent.create({
      userId,
      credentialId: credential._id,
      quotaGroupId: group._id,
      aiModel: model,
      purpose,
      promptTokens: usage?.prompt_tokens ?? 0,
      completionTokens: usage?.completion_tokens ?? 0,
      totalTokens: usage?.total_tokens ?? (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0),
      durationMs: res.durationMs,
      statusCode: res.status,
      outcome: kind ? outcomeFor(kind) : "success",
      errorCode: res.error?.code,
      endpoint: "/chat/completions",
      attempt,
      timestamp: now,
    });

    const set: Record<string, unknown> = {};
    if (res.rateLimit.present) {
      const snapshot: Record<string, unknown> = { observedAt: now, model };
      for (const key of SNAPSHOT_KEYS) if (res.rateLimit[key] !== undefined) snapshot[key] = res.rateLimit[key];
      for (const [k, v] of Object.entries(snapshot)) set[`providerSnapshot.${k}`] = v;
      Object.assign(group.providerSnapshot ?? (group.providerSnapshot = {}), snapshot);
    }

    if (kind === "rate_limited") {
      // Keys from one organization share its quota, so the whole group cools down.
      const until = this.rateLimitCooldown(res, now);
      Object.assign(set, { status: "COOLDOWN", resumeAt: until, statusReason: res.error?.message?.slice(0, 200) ?? "HTTP 429" });
      group.status = "COOLDOWN";
      group.resumeAt = until;
      logger.warn("Groq returned 429; quota group in cooldown", { quotaGroupId: group._id.toString(), until: until.toISOString() });
    }

    if (Object.keys(set).length > 0) await QuotaGroup.updateOne({ _id: group._id }, { $set: set });

    // Apply the 97% rule immediately with the fresh numbers.
    if (kind !== "rate_limited") {
      const windows = await this.usageWindows([group._id], await this.userTimeZone(userId));
      await this.refreshGroupStatus(group, windows.get(group._id.toString()) ?? EMPTY_WINDOW, now, effectiveLimits(group, model));
    }

    return event._id.toString();
  }

  rateLimitCooldown(res: Pick<GroqResponse<unknown>, "rateLimit">, now = new Date()): Date {
    return cooldownUntil(now, res.rateLimit.retryAfterMs, [res.rateLimit.tokensPerMinuteResetAt, res.rateLimit.requestsPerDayResetAt]);
  }

  /** A call that never got an HTTP response (timeout / connection failure). */
  async recordNetworkFailure(params: { userId: Id; credential: IGroqCredential; group: IQuotaGroup; model: string; purpose: string; timedOut: boolean; attempt: number }) {
    const { userId, credential, group, model, purpose, timedOut, attempt } = params;
    await GroqUsageEvent.create({
      userId,
      credentialId: credential._id,
      quotaGroupId: group._id,
      aiModel: model,
      purpose,
      statusCode: 0,
      outcome: "network_error",
      errorCode: timedOut ? "TIMEOUT" : "NETWORK",
      endpoint: "/chat/completions",
      attempt,
      timestamp: new Date(),
    });
  }

  /** Marks the outcome of an already recorded event (e.g. the model returned invalid JSON). */
  async markOutcome(eventId: string, outcome: UsageOutcome, errorCode?: string) {
    await GroqUsageEvent.updateOne({ _id: eventId }, { $set: { outcome, errorCode } });
  }

  /** Evaluates every group against the 97% rule and persists status changes (including recovery). */
  async evaluateGroups(userId: Id, groups: IQuotaGroup[], modelByGroup: Map<string, string>, now = new Date()): Promise<Map<string, GroupEvaluation>> {
    const windows = await this.usageWindows(groups.map((g) => g._id), await this.userTimeZone(userId));
    const result = new Map<string, GroupEvaluation>();
    for (const group of groups) {
      const id = group._id.toString();
      result.set(id, await this.refreshGroupStatus(group, windows.get(id) ?? EMPTY_WINDOW, now, effectiveLimits(group, modelByGroup.get(id))));
    }
    return result;
  }

  private async refreshGroupStatus(group: IQuotaGroup, window: UsageWindow, now: Date, limits: ModelLimits): Promise<GroupEvaluation> {
    const dims = computeDimensions(group.providerSnapshot, limits, window, now);
    const evaluation = evaluateGroup({ status: group.status, resumeAt: group.resumeAt }, dims, now);

    const changed = evaluation.status !== group.status || (evaluation.resumeAt?.getTime() ?? 0) !== (group.resumeAt?.getTime() ?? 0);
    if (changed) {
      group.status = evaluation.status;
      group.resumeAt = evaluation.resumeAt;
      group.statusReason = evaluation.reason;
      await QuotaGroup.updateOne(
        { _id: group._id },
        evaluation.status === "ACTIVE"
          ? { $set: { status: "ACTIVE" }, $unset: { resumeAt: 1, statusReason: 1 } }
          : { $set: { status: evaluation.status, resumeAt: evaluation.resumeAt, statusReason: evaluation.reason } }
      );
      if (evaluation.status === "NEAR_LIMIT") {
        logger.warn("Groq quota group near limit; pausing", { quotaGroupId: group._id.toString(), reason: evaluation.reason });
      }
    }
    return evaluation;
  }

  /**
   * Counters per quota group from recorded usage events: a rolling 60-second window, and the
   * current calendar day, which resets at 12:00 AM in the user's time zone.
   */
  async usageWindows(groupIds: Id[], timeZone: string): Promise<Map<string, UsageWindow>> {
    if (groupIds.length === 0) return new Map();
    const now = new Date();
    const minuteAgo = new Date(now.getTime() - 60_000);
    const { start: dayStart, end: dayEnd } = dayBounds(now, timeZone);
    const since = dayStart < minuteAgo ? dayStart : minuteAgo;

    const rows = await GroqUsageEvent.aggregate<{
      _id: Id;
      requestsToday: number;
      tokensToday: number;
      requestsLastMinute: number;
      tokensLastMinute: number;
      oldestMinute: Date | null;
    }>([
      { $match: { quotaGroupId: { $in: groupIds }, timestamp: { $gte: since }, statusCode: { $gt: 0 } } },
      {
        $group: {
          _id: "$quotaGroupId",
          requestsToday: { $sum: { $cond: [{ $gte: ["$timestamp", dayStart] }, 1, 0] } },
          tokensToday: { $sum: { $cond: [{ $gte: ["$timestamp", dayStart] }, "$totalTokens", 0] } },
          requestsLastMinute: { $sum: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, 1, 0] } },
          tokensLastMinute: { $sum: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, "$totalTokens", 0] } },
          oldestMinute: { $min: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, "$timestamp", null] } },
        },
      },
    ]);

    const result = new Map<string, UsageWindow>(groupIds.map((id) => [id.toString(), { ...EMPTY_WINDOW, dayResetAt: dayEnd }]));
    for (const r of rows) {
      result.set(r._id.toString(), {
        requestsToday: r.requestsToday,
        tokensToday: r.tokensToday,
        requestsLastMinute: r.requestsLastMinute,
        tokensLastMinute: r.tokensLastMinute,
        minuteWindowResetAt: r.oldestMinute ? new Date(new Date(r.oldestMinute).getTime() + 60_000) : undefined,
        dayResetAt: dayEnd,
      });
    }
    return result;
  }

  /** Settings → AI usage: per-key health, quota dimensions, 14-day history and recent calls. */
  async getOverview(userId: Id) {
    const now = new Date();
    const timeZone = await this.userTimeZone(userId);
    const { start: dayStart, end: dayEnd } = dayBounds(now, timeZone);
    const historyStart = new Date(dayStart.getTime() - 13 * 86_400_000);

    const [rawCredentials, groups, today, history, recent, allTime] = await Promise.all([
      GroqCredential.find({ userId }).sort({ createdAt: 1, _id: 1 }).lean(),
      QuotaGroup.find({ userId }).lean(),
      GroqUsageEvent.aggregate<{ requests: number; failed: number; promptTokens: number; completionTokens: number; totalTokens: number }>([
        { $match: { userId, timestamp: { $gte: dayStart } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } },
            promptTokens: { $sum: "$promptTokens" },
            completionTokens: { $sum: "$completionTokens" },
            totalTokens: { $sum: "$totalTokens" },
          },
        },
      ]),
      GroqUsageEvent.aggregate<{ _id: string; requests: number; failed: number; promptTokens: number; completionTokens: number }>([
        { $match: { userId, timestamp: { $gte: historyStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$timestamp", timezone: timeZone } },
            requests: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } },
            promptTokens: { $sum: "$promptTokens" },
            completionTokens: { $sum: "$completionTokens" },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      GroqUsageEvent.find({ userId })
        .select("aiModel purpose promptTokens completionTokens totalTokens durationMs statusCode outcome errorCode attempt timestamp credentialId")
        .sort({ timestamp: -1 })
        .limit(20)
        .lean(),
      GroqUsageEvent.aggregate<{ _id: Id; requests: number }>([{ $match: { userId } }, { $group: { _id: "$credentialId", requests: { $sum: 1 } } }]),
    ]);

    const credentials = toCredentialViews(rawCredentials, groups, now);
    const windows = await this.usageWindows(groups.map((g) => g._id), timeZone);
    const byDay = new Map(history.map((h) => [h._id, h]));
    const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const days: Array<{ date: string; requests: number; failed: number; promptTokens: number; completionTokens: number }> = [];
    for (let i = 0; i < 14; i++) {
      const d = dayKey.format(new Date(historyStart.getTime() + i * 86_400_000 + 12 * 3_600_000));
      const h = byDay.get(d);
      days.push({ date: d, requests: h?.requests ?? 0, failed: h?.failed ?? 0, promptTokens: h?.promptTokens ?? 0, completionTokens: h?.completionTokens ?? 0 });
    }

    const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
    const requestsByCredential = new Map(allTime.map((a) => [a._id.toString(), a.requests]));
    const credentialLabel = new Map(credentials.map((c) => [c.id, c.label]));

    const keys = credentials.map((c, index) => {
      const g = groupById.get(c.quotaGroupId);
      const window = windows.get(c.quotaGroupId) ?? { ...EMPTY_WINDOW, dayResetAt: dayEnd };
      const configured = g?.configuredLimits ?? {};
      const limits = g ? effectiveLimits(g, c.preferredModel) : defaultLimitsFor(c.preferredModel);
      const dims: DimensionUsage[] = computeDimensions(g?.providerSnapshot, limits, window, now);
      return {
        ...c,
        index,
        usable: c.state === "ACTIVE",
        groupName: g?.name ?? c.organizationName,
        sharedWith: credentials.filter((o) => o.quotaGroupId === c.quotaGroupId).length - 1,
        limitsSource: {
          requestsPerMinute: configured.requestsPerMinute ? "configured" : "default",
          requestsPerDay: configured.requestsPerDay ? "configured" : "default",
          tokensPerMinute: configured.tokensPerMinute ? "configured" : "default",
          tokensPerDay: configured.tokensPerDay ? "configured" : "default",
        },
        limits,
        dimensions: dims.map((d) => ({ ...d, remaining: remainingBeforeCutoff(d) })),
        statusReason: g?.statusReason,
        providerSnapshot: g?.providerSnapshot?.observedAt ? g.providerSnapshot : null,
        requestsAllTime: requestsByCredential.get(c.id) ?? 0,
      };
    });

    // Capacity left, counting each quota group once (keys from one organization share it).
    const seenGroups = new Set<string>();
    let requestsLeftToday = 0;
    let tokensLeftToday = 0;
    let requestsLeftThisMinute = 0;
    for (const k of keys) {
      if (!k.usable || seenGroups.has(k.quotaGroupId)) continue;
      seenGroups.add(k.quotaGroupId);
      const local = (dim: string) => k.dimensions.find((d) => d.dimension === dim && d.source === "estimated");
      requestsLeftToday += local("requestsPerDay")?.remaining ?? 0;
      tokensLeftToday += local("tokensPerDay")?.remaining ?? 0;
      requestsLeftThisMinute += local("requestsPerMinute")?.remaining ?? 0;
    }

    const countState = (s: string) => credentials.filter((c) => c.state === s).length;
    return {
      generatedAt: now,
      timeZone,
      dayResetsAt: dayEnd,
      cutoffPercent: 97,
      rotation: "round_robin" as const,
      overview: {
        configured: credentials.length,
        healthy: countState("ACTIVE"),
        nearLimit: countState("NEAR_LIMIT"),
        cooldown: countState("COOLDOWN"),
        invalid: countState("INVALID"),
        disabled: countState("DISABLED"),
        requestsLeftToday,
        tokensLeftToday,
        requestsLeftThisMinute,
      },
      today: today[0] ?? { requests: 0, failed: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      keys,
      history: days,
      recentEvents: recent.map((e) => ({
        id: e._id.toString(),
        timestamp: e.timestamp,
        model: e.aiModel,
        purpose: e.purpose,
        credentialLabel: credentialLabel.get(e.credentialId.toString()) ?? "Deleted key",
        promptTokens: e.promptTokens,
        completionTokens: e.completionTokens,
        totalTokens: e.totalTokens,
        durationMs: e.durationMs,
        statusCode: e.statusCode,
        outcome: e.outcome,
        errorCode: e.errorCode,
        attempt: e.attempt ?? 0,
      })),
    };
  }
}

export const groqUsageService = new GroqUsageService();
