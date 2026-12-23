import { describe, it, expect } from "vitest";
import { parseDuration, parseRateLimitHeaders } from "@/modules/groq/rate-limit-headers";
import {
  DEFAULT_COOLDOWN_MS,
  EMPTY_WINDOW,
  classifyGroqError,
  computeDimensions,
  cooldownUntil,
  evaluateGroup,
  rankGroups,
  remainingBeforeCutoff,
} from "@/modules/groq/quota-policy";
import { dayBounds } from "@/lib/time/timezone";
import { FALLBACK_LIMITS, defaultLimitsFor } from "@/lib/ai/groq-model-limits";
import { effectiveLimits } from "@/modules/groq/groq.service";

const NOW = new Date("2026-11-02T12:00:00.000Z");

describe("Groq duration parsing", () => {
  it.each([
    ["2m59.56s", 179_560],
    ["7.66s", 7_660],
    ["1h2m3s", 3_723_000],
    ["120ms", 120],
    ["30", 30_000],
    ["0.5", 500],
  ])("parses %s", (raw, ms) => {
    expect(parseDuration(raw)).toBe(ms);
  });

  it.each(["", "abc", "5x", "1m garbage"])("rejects %s", (raw) => {
    expect(parseDuration(raw)).toBeUndefined();
  });
});

describe("Groq rate-limit header parsing", () => {
  it("maps request headers to requests-per-DAY and token headers to tokens-per-MINUTE", () => {
    const headers = new Headers({
      "x-ratelimit-limit-requests": "14400",
      "x-ratelimit-remaining-requests": "14370",
      "x-ratelimit-reset-requests": "2m59.56s",
      "x-ratelimit-limit-tokens": "6000",
      "x-ratelimit-remaining-tokens": "5997",
      "x-ratelimit-reset-tokens": "7.66s",
    });
    const parsed = parseRateLimitHeaders(headers, NOW.getTime());
    expect(parsed.present).toBe(true);
    expect(parsed.requestsPerDayLimit).toBe(14400);
    expect(parsed.requestsPerDayRemaining).toBe(14370);
    expect(parsed.requestsPerDayResetAt?.getTime()).toBe(NOW.getTime() + 179_560);
    expect(parsed.tokensPerMinuteLimit).toBe(6000);
    expect(parsed.tokensPerMinuteRemaining).toBe(5997);
    expect(parsed.tokensPerMinuteResetAt?.getTime()).toBe(NOW.getTime() + 7_660);
    expect(parsed.retryAfterMs).toBeUndefined();
  });

  it("parses retry-after seconds and reports absence of rate headers", () => {
    const parsed = parseRateLimitHeaders(new Headers({ "retry-after": "12" }), NOW.getTime());
    expect(parsed.retryAfterMs).toBe(12_000);
    expect(parsed.present).toBe(false);
  });

  it("ignores malformed values instead of inventing numbers", () => {
    const parsed = parseRateLimitHeaders(new Headers({ "x-ratelimit-limit-requests": "lots", "x-ratelimit-remaining-tokens": "-5" }));
    expect(parsed.requestsPerDayLimit).toBeUndefined();
    expect(parsed.tokensPerMinuteRemaining).toBeUndefined();
  });
});

describe("Quota dimensions", () => {
  it("uses provider data when fresh and labels it 'provider'", () => {
    const dims = computeDimensions(
      { requestsPerDayLimit: 1000, requestsPerDayRemaining: 100, requestsPerDayResetAt: new Date(NOW.getTime() + 60_000) },
      {},
      EMPTY_WINDOW,
      NOW
    );
    expect(dims).toEqual([expect.objectContaining({ dimension: "requestsPerDay", used: 900, limit: 1000, ratio: 0.9, source: "provider" })]);
  });

  it("discards provider data whose reset time has passed", () => {
    const dims = computeDimensions(
      { tokensPerMinuteLimit: 6000, tokensPerMinuteRemaining: 0, tokensPerMinuteResetAt: new Date(NOW.getTime() - 1) },
      {},
      EMPTY_WINDOW,
      NOW
    );
    expect(dims).toEqual([]);
  });

  it("tracks all four limits from local counters (today since 12:00 AM, last minute)", () => {
    const dayResetAt = new Date(NOW.getTime() + 3_600_000);
    const window = { requestsLastMinute: 29, tokensLastMinute: 100, requestsToday: 400, tokensToday: 485_000, dayResetAt };
    expect(computeDimensions({}, {}, window, NOW)).toEqual([]);
    const dims = computeDimensions({}, { requestsPerMinute: 30, requestsPerDay: 1000, tokensPerMinute: 6000, tokensPerDay: 500_000 }, window, NOW);
    expect(dims.map((d) => [d.dimension, d.source, d.used])).toEqual([
      ["requestsPerMinute", "estimated", 29],
      ["requestsPerDay", "estimated", 400],
      ["tokensPerMinute", "estimated", 100],
      ["tokensPerDay", "estimated", 485_000],
    ]);
    expect(dims.find((d) => d.dimension === "tokensPerDay")?.resetAt).toEqual(dayResetAt);
  });

  it("reports what is left before the 97% cutoff", () => {
    expect(remainingBeforeCutoff({ used: 0, limit: 30 })).toBe(29);
    expect(remainingBeforeCutoff({ used: 900, limit: 1000 })).toBe(70);
    expect(remainingBeforeCutoff({ used: 990, limit: 1000 })).toBe(0);
  });
});

describe("Daily reset at 12:00 AM in the user's time zone", () => {
  it("computes local midnight bounds", () => {
    // 2026-11-02 12:00 UTC = 17:00 in Karachi (UTC+5): day = 2026-11-01 19:00Z → 2026-11-02 19:00Z
    const { start, end } = dayBounds(NOW, "Asia/Karachi");
    expect(start.toISOString()).toBe("2026-11-01T19:00:00.000Z");
    expect(end.toISOString()).toBe("2026-11-02T19:00:00.000Z");
    expect(dayBounds(NOW, "UTC").start.toISOString()).toBe("2026-11-02T00:00:00.000Z");
    expect(dayBounds(NOW, "Not/AZone").start.toISOString()).toBe("2026-11-02T00:00:00.000Z");
  });

  it("uses model defaults unless the user configured limits", () => {
    expect(effectiveLimits({ configuredLimits: {} }, "llama-3.3-70b-versatile")).toEqual(defaultLimitsFor("llama-3.3-70b-versatile"));
    expect(effectiveLimits({ configuredLimits: { requestsPerDay: 5000 } }, "openai/gpt-oss-20b").requestsPerDay).toBe(5000);
    expect(effectiveLimits({ configuredLimits: {} }, "unknown-model")).toEqual(FALLBACK_LIMITS);
  });
});

describe("97% threshold, cooldown and recovery", () => {
  const fresh = (remaining: number) => ({
    requestsPerDayLimit: 1000,
    requestsPerDayRemaining: remaining,
    requestsPerDayResetAt: new Date(NOW.getTime() + 3_600_000),
  });

  it("stays ACTIVE below 97%", () => {
    const dims = computeDimensions(fresh(31), {}, EMPTY_WINDOW, NOW); // 96.9%
    expect(evaluateGroup({ status: "ACTIVE" }, dims, NOW).status).toBe("ACTIVE");
  });

  it("becomes NEAR_LIMIT at exactly 97% and resumes at the dimension's reset time", () => {
    const dims = computeDimensions(fresh(30), {}, EMPTY_WINDOW, NOW); // 97.0%
    const result = evaluateGroup({ status: "ACTIVE" }, dims, NOW);
    expect(result.status).toBe("NEAR_LIMIT");
    expect(result.resumeAt?.getTime()).toBe(NOW.getTime() + 3_600_000);
    expect(result.reason).toContain("requestsPerDay at 97% (provider)");
  });

  it("triggers on estimated dimensions too", () => {
    const dims = computeDimensions({}, { requestsPerMinute: 30 }, { ...EMPTY_WINDOW, requestsLastMinute: 30 }, NOW);
    expect(evaluateGroup({ status: "ACTIVE" }, dims, NOW).status).toBe("NEAR_LIMIT");
  });

  it("keeps an unexpired COOLDOWN and recovers to ACTIVE after it expires", () => {
    const until = new Date(NOW.getTime() + 30_000);
    expect(evaluateGroup({ status: "COOLDOWN", resumeAt: until }, [], NOW).status).toBe("COOLDOWN");
    expect(evaluateGroup({ status: "COOLDOWN", resumeAt: until }, [], new Date(until.getTime() + 1)).status).toBe("ACTIVE");
  });

  it("recovers from NEAR_LIMIT once the provider window has reset", () => {
    const snapshot = { ...fresh(0), requestsPerDayResetAt: new Date(NOW.getTime() + 1000) };
    const later = new Date(NOW.getTime() + 2000);
    const dims = computeDimensions(snapshot, {}, EMPTY_WINDOW, later);
    expect(evaluateGroup({ status: "NEAR_LIMIT", resumeAt: new Date(NOW.getTime() + 1000) }, dims, later).status).toBe("ACTIVE");
  });

  it("computes cooldown from retry-after, then reset headers, then a default", () => {
    expect(cooldownUntil(NOW, 5_000).getTime()).toBe(NOW.getTime() + 5_000);
    const reset = new Date(NOW.getTime() + 9_000);
    expect(cooldownUntil(NOW, undefined, [undefined, reset]).getTime()).toBe(reset.getTime());
    expect(cooldownUntil(NOW).getTime()).toBe(NOW.getTime() + DEFAULT_COOLDOWN_MS);
  });
});

describe("Quota-group ranking", () => {
  it("excludes non-ACTIVE groups and prefers headroom, then least recently used", () => {
    const ranked = rankGroups([
      { id: "a", evaluation: { status: "ACTIVE" as const, headroom: 0.5 }, lastSelectedAt: new Date(2) },
      { id: "b", evaluation: { status: "NEAR_LIMIT" as const, headroom: 0.9 } },
      { id: "c", evaluation: { status: "ACTIVE" as const, headroom: 0.8 } },
      { id: "d", evaluation: { status: "ACTIVE" as const, headroom: 0.5 }, lastSelectedAt: new Date(1) },
    ]);
    expect(ranked.map((g) => g.id)).toEqual(["c", "d", "a"]);
  });
});

describe("Groq error classification", () => {
  it.each([
    [429, undefined, "rate_limited"],
    [401, "invalid_api_key", "invalid_key"],
    [403, undefined, "invalid_key"],
    [404, "model_not_found", "model_error"],
    [400, "model_decommissioned", "model_error"],
    [400, undefined, "bad_request"],
    [413, undefined, "bad_request"],
    [500, undefined, "provider_error"],
    [503, undefined, "provider_error"],
  ] as const)("HTTP %s / %s → %s", (status, code, kind) => {
    expect(classifyGroqError(status, code)).toBe(kind);
  });
});
