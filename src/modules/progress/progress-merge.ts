/**
 * Merging a second note for the same day into the existing one.
 *
 * The note is split into statements (lines, bullets and sentences). A statement from the new
 * note is added only when the existing note does not already say it (compared after
 * normalising case, punctuation and whitespace, and allowing for small rewordings). The
 * existing text is kept exactly as written; new statements are appended in the user's own
 * words. The AI then structures the merged note, so nothing is invented by the merge itself.
 */

export type SameDayStrategy = "merge" | "replace" | "separate";

export interface MergeResult {
  text: string;
  /** Statements from the new note that were not in the existing one. */
  added: string[];
  /** Statements from the new note that the existing one already covered. */
  duplicates: number;
}

const STOP_WORDS = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "with", "is", "was", "were", "i", "we", "ka", "ki", "ke", "ko", "ne", "se", "aur", "hai", "tha", "thi", "kia", "kiya"]);

/** Splits a note into statements, keeping each one's original wording. */
export function splitStatements(note: string): string[] {
  return note
    .split(/\r?\n/)
    .flatMap((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").split(/(?<=[.!?])\s+(?=[A-Z0-9])/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function normalise(statement: string): string {
  return statement
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(normalised: string): Set<string> {
  return new Set(normalised.split(" ").filter((w) => w.length > 1 && !STOP_WORDS.has(w)));
}

/** True when `candidate` says nothing beyond what one of `existing` already says. */
function isCovered(candidate: string, existing: Array<{ norm: string; words: Set<string> }>, whole: string): boolean {
  const norm = normalise(candidate);
  if (!norm) return true;
  if (whole.includes(norm)) return true;
  const cw = words(norm);
  if (cw.size === 0) return true;
  for (const e of existing) {
    let shared = 0;
    for (const w of cw) if (e.words.has(w)) shared++;
    // Same statement with minor rewording: almost every meaningful word is already there.
    if (shared / cw.size >= 0.85 && cw.size >= 3) return true;
  }
  return false;
}

export function mergeNotes(existing: string, incoming: string): MergeResult {
  const base = existing.trimEnd();
  const existingStatements = splitStatements(base).map((s) => {
    const norm = normalise(s);
    return { norm, words: words(norm) };
  });
  const whole = normalise(base);

  const added: string[] = [];
  let duplicates = 0;
  const seen = new Set<string>();
  for (const statement of splitStatements(incoming)) {
    const key = normalise(statement);
    if (seen.has(key)) continue;
    seen.add(key);
    if (isCovered(statement, existingStatements, whole)) {
      duplicates++;
      continue;
    }
    added.push(statement);
  }

  if (added.length === 0) return { text: existing, added, duplicates };
  const addition = added.length === 1 ? added[0] : added.map((s) => `- ${s}`).join("\n");
  return { text: `${base}\n\n${addition}`, added, duplicates };
}
