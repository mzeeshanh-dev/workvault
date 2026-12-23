import { RateLimitError } from "@/lib/errors";

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

// In-memory rate-limit bucket for rapid request throttling per function instance
const memoryStore = new Map<string, RateLimitRecord>();

// Cleanup stale records periodically
setInterval(() => {
  const now = Date.now();
  for (const [key, record] of Array.from(memoryStore.entries())) {
    if (record.resetAt <= now) {
      memoryStore.delete(key);
    }
  }
}, 60000).unref?.();

export interface RateLimitOptions {
  windowMs: number; // e.g. 60000 for 1 minute
  max: number; // max requests allowed per window
  keyPrefix?: string;
}

/**
 * Checks and increments rate limit for a given identifier (e.g. IP or IP+action).
 * Throws RateLimitError if exceeded.
 */
export function checkRateLimit(identifier: string, options: RateLimitOptions): { remaining: number; resetAt: number } {
  const key = `${options.keyPrefix || "rl"}:${identifier}`;
  const now = Date.now();
  const record = memoryStore.get(key);

  if (!record || record.resetAt <= now) {
    memoryStore.set(key, {
      count: 1,
      resetAt: now + options.windowMs,
    });
    return {
      remaining: options.max - 1,
      resetAt: now + options.windowMs,
    };
  }

  record.count += 1;

  if (record.count > options.max) {
    const retryAfterSec = Math.ceil((record.resetAt - now) / 1000);
    throw new RateLimitError(`Too many requests. Please try again in ${retryAfterSec} seconds.`, {
      retryAfter: retryAfterSec,
      resetAt: record.resetAt,
    });
  }

  return {
    remaining: options.max - record.count,
    resetAt: record.resetAt,
  };
}

export function getClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  const realIp = headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim();
  }
  return "127.0.0.1";
}

