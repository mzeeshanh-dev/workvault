/**
 * Pure quota evaluation and routing policy. No I/O — every input is passed in — so the 97%
 * threshold, cooldown and recovery rules are fully unit-testable.
 */

export const NEAR_LIMIT_THRESHOLD = 0.97;
/** Fallback cooldown after a 429 that carried neither retry-after nor a reset header. */
export const DEFAULT_COOLDOWN_MS = 60_000;

export type GroupStatus = "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN";
export type Dimension = "requestsPerDay" | "tokensPerMinute" | "requestsPerMinute" | "tokensPerDay";

export interface ProviderSnapshot {
  requestsPerDayLimit?: number;
  requestsPerDayRemaining?: number;
  requestsPerDayResetAt?: Date;
  tokensPerMinuteLimit?: number;
  tokensPerMinuteRemaining?: number;
  tokensPerMinuteResetAt?: Date;
}

export interface ConfiguredLimits {
  requestsPerMinute?: number;
  requestsPerDay?: number;
  tokensPerMinute?: number;
  tokensPerDay?: number;
}

/** Local counters derived from recorded usage events. "Today" starts at 12:00 AM in the user's time zone. */
export interface UsageWindow {
  requestsLastMinute: number;
  tokensLastMinute: number;
  requestsToday: number;
  tokensToday: number;
  /** When the oldest event in the minute window leaves it. */
  minuteWindowResetAt?: Date;
  /** Next 12:00 AM in the user's time zone. */
  dayResetAt?: Date;
}

export interface DimensionUsage {
  dimension: Dimension;
  used: number;
  limit: number;
  ratio: number;
  /** `estimated` = WorkVault's own counters vs. the effective limit; `provider` = Groq response headers. */
  source: "provider" | "estimated";
  resetAt?: Date;
}

export const EMPTY_WINDOW: UsageWindow = { requestsLastMinute: 0, tokensLastMinute: 0, requestsToday: 0, tokensToday: 0 };

function usage(dimension: Dimension, used: number, limit: number, source: DimensionUsage["source"], resetAt?: Date): DimensionUsage {
  const safeUsed = Math.max(0, used);
  return { dimension, used: safeUsed, limit, ratio: limit > 0 ? safeUsed / limit : 0, source, resetAt };
}

/**
 * All four limits (RPM, RPD, TPM, TPD) are tracked from WorkVault's own usage records against the
 * effective limits (user-configured, else model defaults). Fresh Groq headers (RPD, TPM) are added
 * as extra provider-reported dimensions, so whichever is closer to its limit wins.
 */
export function computeDimensions(
  snapshot: ProviderSnapshot | undefined,
  limits: ConfiguredLimits | undefined,
  window: UsageWindow,
  now: Date
): DimensionUsage[] {
  const dims: DimensionUsage[] = [];
  const s = snapshot ?? {};
  const l = limits ?? {};

  if (l.requestsPerMinute) dims.push(usage("requestsPerMinute", window.requestsLastMinute, l.requestsPerMinute, "estimated", window.minuteWindowResetAt));
  if (l.requestsPerDay) dims.push(usage("requestsPerDay", window.requestsToday, l.requestsPerDay, "estimated", window.dayResetAt));
  if (l.tokensPerMinute) dims.push(usage("tokensPerMinute", window.tokensLastMinute, l.tokensPerMinute, "estimated", window.minuteWindowResetAt));
  if (l.tokensPerDay) dims.push(usage("tokensPerDay", window.tokensToday, l.tokensPerDay, "estimated", window.dayResetAt));

  const rpdFresh =
    s.requestsPerDayLimit !== undefined && s.requestsPerDayRemaining !== undefined && (!s.requestsPerDayResetAt || s.requestsPerDayResetAt > now);
  if (rpdFresh) {
    dims.push(usage("requestsPerDay", (s.requestsPerDayLimit as number) - (s.requestsPerDayRemaining as number), s.requestsPerDayLimit as number, "provider", s.requestsPerDayResetAt));
  }
  const tpmFresh =
    s.tokensPerMinuteLimit !== undefined && s.tokensPerMinuteRemaining !== undefined && (!s.tokensPerMinuteResetAt || s.tokensPerMinuteResetAt > now);
  if (tpmFresh) {
    dims.push(usage("tokensPerMinute", (s.tokensPerMinuteLimit as number) - (s.tokensPerMinuteRemaining as number), s.tokensPerMinuteLimit as number, "provider", s.tokensPerMinuteResetAt));
  }

  return dims;
}

/** Units still available before the cutoff (97 % of the limit). */
export function remainingBeforeCutoff(d: Pick<DimensionUsage, "used" | "limit">, threshold = NEAR_LIMIT_THRESHOLD): number {
  return Math.max(0, Math.floor(d.limit * threshold) - d.used);
}

export interface GroupEvaluation {
  status: GroupStatus;
  resumeAt?: Date;
  reason?: string;
  /** 1 - highest ratio across dimensions (1 when nothing is known). */
  headroom: number;
}

/**
 * - An unexpired COOLDOWN (set after a 429) stays in COOLDOWN.
 * - Any known dimension at ≥ 97% → NEAR_LIMIT until that dimension resets.
 * - Otherwise ACTIVE (this is also how a group recovers after its reset time).
 */
export function evaluateGroup(
  current: { status?: GroupStatus | string; resumeAt?: Date },
  dims: DimensionUsage[],
  now: Date,
  threshold: number = NEAR_LIMIT_THRESHOLD
): GroupEvaluation {
  const maxRatio = dims.reduce((m, d) => Math.max(m, d.ratio), 0);
  const headroom = Math.max(0, 1 - maxRatio);

  if (current.status === "COOLDOWN" && current.resumeAt && current.resumeAt > now) {
    return { status: "COOLDOWN", resumeAt: current.resumeAt, reason: "Rate limited by Groq (429)", headroom: 0 };
  }

  const hot = dims.filter((d) => d.ratio >= threshold);
  if (hot.length > 0) {
    const resetTimes = hot.map((d) => d.resetAt?.getTime() ?? now.getTime() + DEFAULT_COOLDOWN_MS);
    return {
      status: "NEAR_LIMIT",
      resumeAt: new Date(Math.max(...resetTimes)),
      reason: hot.map((d) => `${d.dimension} at ${Math.round(d.ratio * 100)}% (${d.source})`).join(", "),
      headroom,
    };
  }

  return { status: "ACTIVE", headroom };
}

/** Cooldown end after a 429: `retry-after` first, then the relevant reset header, then a default. */
export function cooldownUntil(now: Date, retryAfterMs?: number, resetCandidates: Array<Date | undefined> = []): Date {
  if (retryAfterMs !== undefined && retryAfterMs > 0) return new Date(now.getTime() + retryAfterMs);
  const future = resetCandidates.filter((d): d is Date => !!d && d > now).map((d) => d.getTime());
  if (future.length > 0) return new Date(Math.min(...future));
  return new Date(now.getTime() + DEFAULT_COOLDOWN_MS);
}

export type GroqErrorKind = "rate_limited" | "invalid_key" | "forbidden" | "model_error" | "bad_request" | "provider_error";

const MODEL_CODES = new Set(["model_not_found", "model_decommissioned", "model_terms_required", "model_permission_blocked_org"]);

/**
 * Maps an HTTP status + Groq error code to a routing decision category.
 * - 401 / `invalid_api_key`: the credential itself is invalid (stop using it until re-tested)
 * - 403: access denied; model-permission codes are model errors, anything else is a key-level
 *   authorization problem that is cooled down rather than treated as an invalid key
 * - 498 (Groq capacity) and 5xx: transient provider errors
 */
export function classifyGroqError(status: number, code?: string): GroqErrorKind {
  if (code && MODEL_CODES.has(code)) return "model_error";
  if (code === "invalid_api_key") return "invalid_key";
  if (code === "rate_limit_exceeded") return "rate_limited";
  if (status === 429) return "rate_limited";
  if (status === 401) return "invalid_key";
  if (status === 403) return "forbidden";
  if (status === 404) return "model_error";
  if (status >= 500 || status === 498) return "provider_error";
  return "bad_request";
}

/** Cooldown for a key after a 403 that was not a model-permission error. */
export const FORBIDDEN_COOLDOWN_MS = 15 * 60_000;
const TRANSIENT_BASE_MS = 15_000;
const TRANSIENT_MAX_MS = 5 * 60_000;

/** Exponential cooldown after consecutive 5xx / network failures on one key (15 s, 30 s, ... up to 5 min). */
export function transientCooldownMs(consecutiveFailures: number): number {
  const n = Math.max(1, consecutiveFailures);
  return Math.min(TRANSIENT_MAX_MS, TRANSIENT_BASE_MS * 2 ** (n - 1));
}
