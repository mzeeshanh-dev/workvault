/**
 * What WorkVault knows about Groq chat models.
 *
 * Structured tasks (JSON enrichment, knowledge extraction) and the records assistant (tool
 * calling) need a capable model. Small models such as `allam-2-7b` return empty or malformed
 * JSON and reject tool calls with HTTP 400, so a request that needs a capability is routed to
 * the best model the key can use, even when the key's preferred model is a weaker one.
 */

export type ModelCapability = "json" | "tools";

/** Best first. All support JSON mode and tool calling on Groq. */
export const RECOMMENDED_MODELS = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "moonshotai/kimi-k2-instruct-0905",
  "moonshotai/kimi-k2-instruct",
  "meta-llama/llama-4-maverick-17b-128e-instruct",
  "qwen/qwen3-32b",
  "openai/gpt-oss-20b",
  "meta-llama/llama-4-scout-17b-16e-instruct",
  "llama-3.1-8b-instant",
] as const;

/** Models known not to handle structured output or tools reliably. */
const WEAK_MODEL_PATTERNS = [/^allam-/i, /^gemma/i, /compound/i];

export function isWeakModel(model: string): boolean {
  return WEAK_MODEL_PATTERNS.some((p) => p.test(model));
}

export function isRecommendedModel(model: string): boolean {
  return (RECOMMENDED_MODELS as readonly string[]).includes(model);
}

/** The best recommended model in `available`, else the first non-weak one, else null. */
export function bestAvailableModel(available: readonly string[]): string | null {
  for (const m of RECOMMENDED_MODELS) if (available.includes(m)) return m;
  return available.find((m) => !isWeakModel(m)) ?? null;
}

/**
 * The model to call for a request. Plain text tasks use the user's preferred model. Tasks that
 * need JSON or tools keep it only when it is not known to be weak; otherwise the best capable
 * model on the same key is used.
 */
export function selectModel(preferred: string, available: readonly string[], needs: readonly ModelCapability[]): string {
  if (needs.length === 0 || !isWeakModel(preferred)) return preferred;
  return bestAvailableModel(available) ?? preferred;
}

/** Sorts a key's models for display: recommended first (in rank order), then the rest A→Z. */
export function sortModelsForDisplay(models: readonly string[]): string[] {
  const rank = (m: string) => {
    const i = (RECOMMENDED_MODELS as readonly string[]).indexOf(m);
    return i === -1 ? RECOMMENDED_MODELS.length + (isWeakModel(m) ? 1 : 0) : i;
  };
  return [...models].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Groq's message when the chosen model cannot do tool calling or JSON mode. */
export function isCapabilityError(message: string | undefined): boolean {
  return !!message && /(tool calling|tool use|json mode|response_format).{0,40}not supported|not supported.{0,40}(tool|json)/i.test(message);
}
