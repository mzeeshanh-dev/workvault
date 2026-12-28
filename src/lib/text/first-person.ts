/**
 * Daily progress is the author's own record, so AI text about it is written in the first person
 * ("I fixed…"), never as "the developer fixed…". The enrichment prompt asks for this. This helper
 * also rewrites the third-person references a model slips in, including entries saved before the
 * rule, wherever that text is shown or exported.
 *
 * Only "the developer" / "this developer" are rewritten. "The user" and "the author" are left alone:
 * in a dev note they usually mean the app's users or a data field. Compound nouns such as
 * "the developer portal" are left alone too.
 */

const NOT_A_PERSON = "(?!\\s+(?:portal|console|mode|tools?|docs|documentation|account|api|keys?|dashboard|settings|experience|guide|edition|program|preview|options?|menu)\\b)";
const PERSON = `\\b(?:the|this) developer`;
/** Start of a clause: start of text, after sentence punctuation, or after a joining word. */
const CLAUSE_START = /(^|[.!?;:]\s+|\n\s*|(?:^|\s)(?:and|but|then|so|because|while|when|where|after|before|also)\s+)$/i;
const SENTENCE_START = /(^|[.!?]\s+|\n\s*)$/;

const AUX: Record<string, string> = { has: "have", is: "am", was: "was", does: "do", "hasn't": "haven't", "isn't": "am not", "doesn't": "don't" };

export function toFirstPerson(text: string): string {
  if (!text || !/developer/i.test(text)) return text;
  let out = text;

  // Possessive: "the developer's" → "my".
  out = out.replace(new RegExp(`${PERSON}'s\\b`, "gi"), (_m, offset: number, whole: string) => (SENTENCE_START.test(whole.slice(0, offset)) ? "My" : "my"));

  // Subject with an auxiliary: "The developer has fixed" → "I have fixed".
  out = out.replace(new RegExp(`${PERSON}\\s+(has|is|was|does|hasn't|isn't|doesn't)\\b`, "gi"), (_m, aux: string) => `I ${AUX[aux.toLowerCase()] ?? aux}`);

  // Remaining references: a subject at a clause start → "I", otherwise an object → "me".
  out = out.replace(new RegExp(`${PERSON}${NOT_A_PERSON}\\b`, "gi"), (_m, offset: number, whole: string) => (CLAUSE_START.test(whole.slice(0, offset)) ? "I" : "me"));

  return out;
}

/** Applies {@link toFirstPerson} to each string of a list. */
export function listToFirstPerson(values: string[]): string[] {
  return values.map(toFirstPerson);
}

/**
 * Rewrites every AI-written text field of an insights object (summary, description, work items
 * and the lists) to the first person. Keywords and other non-prose fields pass through unchanged
 * because they rarely contain "the developer".
 */
export function firstPersonInsights<T extends object>(insights: T): T {
  // A hydrated Mongoose subdocument is converted first so only its data fields are copied.
  const plain = typeof (insights as { toObject?: unknown }).toObject === "function" ? (insights as { toObject: () => object }).toObject() : insights;
  const out: Record<string, unknown> = { ...(plain as Record<string, unknown>) };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === "string") out[key] = toFirstPerson(value);
    else if (Array.isArray(value))
      out[key] = value.map((v) =>
        typeof v === "string" ? toFirstPerson(v) : v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" ? { ...(v as object), text: toFirstPerson((v as { text: string }).text) } : v
      );
  }
  return out as T;
}
