/**
 * Default per-model limits used when the user has not entered their own (Settings → AI usage).
 * Values are Groq's published free/developer-tier figures at the time of writing and differ by
 * account and plan — the authoritative numbers are at console.groq.com/settings/limits.
 */
export interface ModelLimits {
  requestsPerMinute: number;
  requestsPerDay: number;
  tokensPerMinute: number;
  tokensPerDay: number;
}

const DEFAULTS: Record<string, ModelLimits> = {
  "llama-3.3-70b-versatile": { requestsPerMinute: 30, requestsPerDay: 1_000, tokensPerMinute: 12_000, tokensPerDay: 100_000 },
  "llama-3.1-8b-instant": { requestsPerMinute: 30, requestsPerDay: 14_400, tokensPerMinute: 6_000, tokensPerDay: 500_000 },
  "openai/gpt-oss-20b": { requestsPerMinute: 30, requestsPerDay: 1_000, tokensPerMinute: 8_000, tokensPerDay: 200_000 },
  "openai/gpt-oss-120b": { requestsPerMinute: 30, requestsPerDay: 1_000, tokensPerMinute: 8_000, tokensPerDay: 200_000 },
};

/** Conservative fallback for models not listed above. */
export const FALLBACK_LIMITS: ModelLimits = { requestsPerMinute: 30, requestsPerDay: 1_000, tokensPerMinute: 6_000, tokensPerDay: 100_000 };

export function defaultLimitsFor(model?: string): ModelLimits {
  return (model && DEFAULTS[model]) || FALLBACK_LIMITS;
}
