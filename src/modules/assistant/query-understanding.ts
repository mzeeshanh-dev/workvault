import { ResolvedRange, resolveDateRange } from "@/lib/time/date-range";

/**
 * Rule-based reading of a question, done on the server before any model call: what kind of
 * answer is wanted, which period and project it is about, and which words are worth searching
 * for. It decides what is retrieved, so the model cannot skip a source or miscalculate a date.
 */
export type QueryIntent = "activity" | "open_items" | "decisions" | "overview" | "other";

export interface QueryContext {
  intent: QueryIntent;
  from?: string;
  to?: string;
  label?: string;
}

export interface UnderstoodQuery {
  intent: QueryIntent;
  range: ResolvedRange | null;
  /** The period was carried over from the previous question. */
  followUp: boolean;
  /** Words that describe a subject (module, technology, feature), safe to search for. */
  topics: string[];
  /** A project of the scope named in the question. */
  projectName?: string;
}

/** Words about asking, time or "work" in general. Searching for them hides matching records. */
const GENERIC = new Set(
  (
    "work works worked working progress done did doing do made make week weeks month months year day days today yesterday last this past previous recent recently lately " +
    "project projects summary summarize summarise everything anything something all any update updates activity activities task tasks thing things stuff " +
    "what when where which who why how the and for with from about that those these them then also have has had was were are you your our can could would should " +
    "implement implemented implementing feature features change changed changes complete completed pending remaining incomplete unfinished blocker blockers blocking issue issues " +
    "next overview explain tell show list give please most more time since between during earlier still yet current currently " +
    "maine maina mene mein kia kiya kaam kam kya kab kahan konsa konsi hafte haftay pichle pichlay mahine aaj aur hai tha thi karna karni kiye hua hui " +
    "january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday"
  ).split(" ")
);

export function topicTerms(text: string): string[] {
  const words = text.toLowerCase().match(/[\p{L}\p{N}_.-]{3,}/gu) ?? [];
  return Array.from(new Set(words.map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))))
    .filter((w) => w.length >= 3 && !GENERIC.has(w) && !/^[\d.-]+$/.test(w))
    .slice(0, 8);
}

function intentOf(q: string, hasRange: boolean): QueryIntent {
  if (/\b(pending|remaining|incomplete|unfinished|unresolved|blocker|blockers|blocking|to-?do|next|baqi|baki)\b/.test(q)) return "open_items";
  if (/\b(why|decision|decisions|decided|chose|choose|architecture|rationale|design)\b/.test(q)) return "decisions";
  if (/\b(overview|project summary|summary of (?:the|this|my) project|about (?:the|this) project|tech stack|technologies|database)\b/.test(q)) return "overview";
  if (hasRange || /\b(work|worked|progress|implement|implemented|fix|fixed|built|added|changed|latest|kaam|kia|kiya)\b/.test(q)) return "activity";
  return "other";
}

/** Phrases that point back at the previous question. */
const BACK_REFERENCE = /\b(that|those|them|same|then|which of|that period|that time|us(?: waqt| hafte)?|wo|woh)\b|^\s*(and|aur|also|what about)\b/;

export function understandQuery(question: string, today: string, projectNames: string[], previous?: QueryContext): UnderstoodQuery {
  const q = question.toLowerCase();
  let range = resolveDateRange(q, today);
  let followUp = false;
  if (!range && previous?.from && previous.to && BACK_REFERENCE.test(q)) {
    range = { from: previous.from, to: previous.to, label: previous.label ?? `${previous.from} to ${previous.to}` };
    followUp = true;
  }
  const named = projectNames.filter((n) => q.includes(n.toLowerCase()));
  const projectName = named.length === 1 ? named[0] : undefined;
  const own = new Set(projectName ? topicTerms(projectName) : []);
  return { intent: intentOf(q, !!range), range, followUp, topics: topicTerms(q).filter((t) => !own.has(t)), projectName };
}
