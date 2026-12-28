import { describe, it, expect } from "vitest";
import { RotationCandidate, candidateState, earliestRecovery, rotationOrder } from "@/modules/groq/key-rotation";
import {
  EMPTY_WINDOW,
  classifyGroqError,
  computeDimensions,
  cooldownUntil,
  evaluateGroup,
  remainingBeforeCutoff,
  transientCooldownMs,
} from "@/modules/groq/quota-policy";
import { parseRateLimitHeaders } from "@/modules/groq/rate-limit-headers";

const now = new Date("2026-12-20T10:00:00Z");
const key = (id: string, patch: Partial<RotationCandidate> = {}): RotationCandidate => ({ id, isActive: true, isValid: true, groupStatus: "ACTIVE", ...patch });

describe("Round-robin key rotation", () => {
  const keys = [key("1"), key("2"), key("3"), key("4")];

  it("serves turns 1..6 as keys 1,2,3,4,1,2", () => {
    const firsts = [1, 2, 3, 4, 5, 6].map((turn) => rotationOrder(keys, turn, now)[0].id);
    expect(firsts).toEqual(["1", "2", "3", "4", "1", "2"]);
  });

  it("orders fallbacks around the ring starting at the turn's key", () => {
    expect(rotationOrder(keys, 3, now).map((k) => k.id)).toEqual(["3", "4", "1", "2"]);
  });

  it("skips disabled, invalid, cooling-down and near-limit keys without stalling on a neighbour", () => {
    const ring = [
      key("1"),
      key("2", { cooldownUntil: new Date(now.getTime() + 60_000) }),
      key("3", { isActive: false }),
      key("4", { isValid: false }),
      key("5", { groupStatus: "NEAR_LIMIT", groupResumeAt: new Date(now.getTime() + 60_000) }),
      key("6"),
    ];
    expect(rotationOrder(ring, 2, now).map((k) => k.id)).toEqual(["6", "1"]);
    expect(rotationOrder(ring, 1, now).map((k) => k.id)).toEqual(["1", "6"]);
  });

  it("brings a key back once its cooldown has passed", () => {
    const k = key("x", { cooldownUntil: new Date(now.getTime() - 1) });
    expect(candidateState(k, now)).toBe("ACTIVE");
    expect(candidateState(key("y", { cooldownUntil: new Date(now.getTime() + 1) }), now)).toBe("COOLDOWN");
  });

  it("reports the earliest recovery time across recoverable keys only", () => {
    const soon = new Date(now.getTime() + 30_000);
    const later = new Date(now.getTime() + 90_000);
    expect(earliestRecovery([key("a", { cooldownUntil: later }), key("b", { cooldownUntil: soon }), key("c", { isActive: false, cooldownUntil: new Date(now.getTime() + 1000) })], now)).toEqual(soon);
    expect(earliestRecovery([key("a", { isValid: false })], now)).toBeUndefined();
  });

  it("handles empty rings and huge turn numbers", () => {
    expect(rotationOrder([], 5, now)).toEqual([]);
    expect(rotationOrder(keys, 1_000_001, now)[0].id).toBe("1");
  });
});

describe("Groq error classification", () => {
  it("maps statuses and codes to routing decisions", () => {
    expect(classifyGroqError(429)).toBe("rate_limited");
    expect(classifyGroqError(400, "rate_limit_exceeded")).toBe("rate_limited");
    expect(classifyGroqError(401)).toBe("invalid_key");
    expect(classifyGroqError(400, "invalid_api_key")).toBe("invalid_key");
    expect(classifyGroqError(403)).toBe("forbidden");
    expect(classifyGroqError(403, "model_permission_blocked_org")).toBe("model_error");
    expect(classifyGroqError(404, "model_not_found")).toBe("model_error");
    expect(classifyGroqError(500)).toBe("provider_error");
    expect(classifyGroqError(503)).toBe("provider_error");
    expect(classifyGroqError(498)).toBe("provider_error");
    expect(classifyGroqError(400, "tool_use_failed")).toBe("bad_request");
  });

  it("cools transient failures down exponentially with a ceiling", () => {
    expect(transientCooldownMs(1)).toBe(15_000);
    expect(transientCooldownMs(2)).toBe(30_000);
    expect(transientCooldownMs(3)).toBe(60_000);
    expect(transientCooldownMs(50)).toBe(5 * 60_000);
  });

  it("uses Retry-After first, then the nearest reset, then a default", () => {
    expect(cooldownUntil(now, 12_000).getTime()).toBe(now.getTime() + 12_000);
    const reset = new Date(now.getTime() + 40_000);
    expect(cooldownUntil(now, undefined, [new Date(now.getTime() - 5), reset]).getTime()).toBe(reset.getTime());
    expect(cooldownUntil(now).getTime()).toBe(now.getTime() + 60_000);
  });

  it("parses Groq rate-limit headers", () => {
    const rl = parseRateLimitHeaders(
      new Headers({
        "retry-after": "7",
        "x-ratelimit-limit-requests": "1000",
        "x-ratelimit-remaining-requests": "10",
        "x-ratelimit-limit-tokens": "6000",
        "x-ratelimit-remaining-tokens": "100",
        "x-ratelimit-reset-tokens": "7.66s",
      })
    );
    expect(rl.present).toBe(true);
    expect(rl.retryAfterMs).toBe(7000);
    expect(rl.requestsPerDayRemaining).toBe(10);
    expect(rl.tokensPerMinuteRemaining).toBe(100);
  });
});

describe("97% quota rule", () => {
  it("pauses a group at 97% of a known limit and recovers after the reset", () => {
    const resetAt = new Date(now.getTime() + 30_000);
    const dims = computeDimensions(undefined, { requestsPerMinute: 100 }, { ...EMPTY_WINDOW, requestsLastMinute: 97, minuteWindowResetAt: resetAt }, now);
    const hot = evaluateGroup({ status: "ACTIVE" }, dims, now);
    expect(hot.status).toBe("NEAR_LIMIT");
    expect(hot.resumeAt).toEqual(resetAt);
    const cool = computeDimensions(undefined, { requestsPerMinute: 100 }, { ...EMPTY_WINDOW, requestsLastMinute: 50 }, now);
    expect(evaluateGroup({ status: "NEAR_LIMIT", resumeAt: new Date(now.getTime() - 1) }, cool, now).status).toBe("ACTIVE");
  });

  it("keeps an unexpired 429 cooldown and counts remaining units before the cutoff", () => {
    expect(evaluateGroup({ status: "COOLDOWN", resumeAt: new Date(now.getTime() + 5000) }, [], now).status).toBe("COOLDOWN");
    expect(remainingBeforeCutoff({ used: 90, limit: 100 })).toBe(7);
  });
});
