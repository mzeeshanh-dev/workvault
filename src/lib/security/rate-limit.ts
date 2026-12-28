import "server-only";
import { RateLimitBucket } from "@/infrastructure/database/models/RateLimitBucket";
import { RateLimitError } from "@/lib/errors";

export interface RateLimitPolicy {
  /** Window length in milliseconds. */
  windowMs: number;
  /** Requests allowed per window. */
  max: number;
  /** Namespace, e.g. `login` or `ai`. */
  name: string;
}

export interface RateLimitResult {
  remaining: number;
  resetAt: Date;
}

/** Named policies so limits are defined in one place. */
export const RATE_LIMITS = {
  login: { name: "login", windowMs: 15 * 60_000, max: 20 },
  register: { name: "register", windowMs: 60 * 60_000, max: 10 },
  refresh: { name: "refresh", windowMs: 60_000, max: 60 },
  ai: { name: "ai", windowMs: 60_000, max: 30 },
  assistant: { name: "assistant", windowMs: 60_000, max: 12 },
  groqKeyChange: { name: "groq-key", windowMs: 60_000, max: 10 },
  upload: { name: "upload", windowMs: 60_000, max: 30 },
  export: { name: "export", windowMs: 60_000, max: 20 },
  telemetry: { name: "telemetry", windowMs: 60_000, max: 120 },
  adminAssistant: { name: "admin-assistant", windowMs: 60_000, max: 10 },
} satisfies Record<string, RateLimitPolicy>;

/**
 * Fixed-window counter stored in MongoDB, so the limit holds across every serverless instance
 * (an in-memory map only limits one instance). One atomic `$inc` upsert per check.
 */
export class RateLimiter {
  async consume(identifier: string, policy: RateLimitPolicy, now = Date.now()): Promise<RateLimitResult> {
    const windowStart = new Date(Math.floor(now / policy.windowMs) * policy.windowMs);
    const resetAt = new Date(windowStart.getTime() + policy.windowMs);
    const key = `${policy.name}:${identifier}`;

    const increment = () =>
      RateLimitBucket.findOneAndUpdate(
        { key, windowStart },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(resetAt.getTime() + 60_000) } },
        { upsert: true, returnDocument: "after" }
      ).lean();

    let bucket;
    try {
      bucket = await increment();
    } catch (err) {
      // Concurrent first requests in a window race on the upsert; retry against the winner.
      if ((err as { code?: number }).code !== 11000) throw err;
      bucket = await increment();
    }

    const count = bucket?.count ?? 1;
    if (count > policy.max) {
      const retryAfter = Math.max(1, Math.ceil((resetAt.getTime() - now) / 1000));
      throw new RateLimitError(`Too many requests. Please try again in ${retryAfter} seconds.`, { retryAfter, resetAt: resetAt.toISOString() });
    }
    return { remaining: policy.max - count, resetAt };
  }
}

export const rateLimiter = new RateLimiter();

/**
 * Client IP for rate limiting. On Vercel `x-forwarded-for` is set by the platform; the first
 * entry is the client. Falls back to a constant so limits still apply when no header exists.
 */
export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  return "unknown";
}
