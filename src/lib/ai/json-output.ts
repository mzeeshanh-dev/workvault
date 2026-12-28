import type { z } from "zod";

/**
 * Parses JSON produced by a model (optionally wrapped in prose or a code fence) and validates
 * it with `schema`. Returns null when the output is unusable — callers must never guess.
 */
export function parseJsonOutput<T extends z.ZodTypeAny>(raw: string, schema: T): z.infer<T> | null {
  // Reasoning models may prefix their answer with a <think> block that contains braces.
  raw = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^```(?:json)?\s*|\s*```$/g, "");
  const candidates = [raw.trim()];
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(raw.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const parsed = schema.safeParse(JSON.parse(candidate));
      if (parsed.success) return parsed.data;
    } catch {
      // try the next candidate
    }
  }
  return null;
}
