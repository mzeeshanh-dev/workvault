/**
 * Parsing of Groq rate-limit response headers.
 *
 * Groq semantics (https://console.groq.com/docs/rate-limits):
 *   x-ratelimit-limit-requests      → requests per DAY (RPD) limit
 *   x-ratelimit-remaining-requests  → requests remaining today
 *   x-ratelimit-reset-requests      → time until the RPD window resets, e.g. "2m59.56s"
 *   x-ratelimit-limit-tokens        → tokens per MINUTE (TPM) limit
 *   x-ratelimit-remaining-tokens    → tokens remaining in the current minute
 *   x-ratelimit-reset-tokens        → time until the TPM window resets, e.g. "7.66s"
 *   retry-after                     → seconds to wait (only on 429)
 *
 * Requests-per-minute and tokens-per-day are NOT reported by Groq; WorkVault estimates them
 * from its own usage records.
 */

export interface ParsedRateLimit {
  requestsPerDayLimit?: number;
  requestsPerDayRemaining?: number;
  requestsPerDayResetAt?: Date;
  tokensPerMinuteLimit?: number;
  tokensPerMinuteRemaining?: number;
  tokensPerMinuteResetAt?: Date;
  retryAfterMs?: number;
  /** True when at least one x-ratelimit-* header was present. */
  present: boolean;
}

const UNIT_MS: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };

/**
 * Parses Go-style durations used by Groq ("1h2m3.5s", "2m59.56s", "7.66s", "120ms").
 * A bare number is interpreted as seconds. Returns undefined for anything unparseable.
 */
export function parseDuration(raw: string | null | undefined): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const value = raw.trim();
  if (!value) return undefined;

  if (/^\d+(\.\d+)?$/.test(value)) {
    return Math.round(Number(value) * 1000);
  }

  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g;
  let total = 0;
  let consumed = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value)) !== null) {
    total += Number(match[1]) * UNIT_MS[match[2]];
    consumed += match[0].length;
  }
  if (consumed !== value.length || consumed === 0) return undefined;
  return Math.round(total);
}

function parseNumber(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** `retry-after` may be seconds or an HTTP date. */
function parseRetryAfter(raw: string | null, now: number): number | undefined {
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(raw);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export function parseRateLimitHeaders(headers: Headers, now: number = Date.now()): ParsedRateLimit {
  const resetRequests = parseDuration(headers.get("x-ratelimit-reset-requests"));
  const resetTokens = parseDuration(headers.get("x-ratelimit-reset-tokens"));

  const parsed: ParsedRateLimit = {
    requestsPerDayLimit: parseNumber(headers.get("x-ratelimit-limit-requests")),
    requestsPerDayRemaining: parseNumber(headers.get("x-ratelimit-remaining-requests")),
    requestsPerDayResetAt: resetRequests !== undefined ? new Date(now + resetRequests) : undefined,
    tokensPerMinuteLimit: parseNumber(headers.get("x-ratelimit-limit-tokens")),
    tokensPerMinuteRemaining: parseNumber(headers.get("x-ratelimit-remaining-tokens")),
    tokensPerMinuteResetAt: resetTokens !== undefined ? new Date(now + resetTokens) : undefined,
    retryAfterMs: parseRetryAfter(headers.get("retry-after"), now),
    present: false,
  };

  parsed.present = [
    parsed.requestsPerDayLimit,
    parsed.requestsPerDayRemaining,
    parsed.tokensPerMinuteLimit,
    parsed.tokensPerMinuteRemaining,
  ].some((v) => v !== undefined);

  return parsed;
}
