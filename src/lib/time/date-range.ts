import { addDays, weekStart } from "@/lib/time/timezone";

/**
 * Deterministic reading of the period a question asks about (English and Roman Urdu).
 * All values are calendar dates (`YYYY-MM-DD`, both ends inclusive) relative to `today`,
 * which the caller computes in the user's time zone. Weeks run Monday to Sunday.
 */
export interface ResolvedRange {
  from: string;
  to: string;
  label: string;
  /** True when the question was vague ("recently") and a default window was chosen. */
  assumed?: boolean;
}

const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)";

const pad = (n: number) => String(n).padStart(2, "0");
const monthNumber = (name: string) => MONTHS.findIndex((m) => m.startsWith(name.slice(0, 3))) + 1;

function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${pad(month)}-01`, to: `${year}-${pad(month)}-${pad(last)}` };
}

/** A day and month without a year means the most recent one that is not in the future. */
function dayOfMonth(day: number, month: number, today: string, year?: number): string | null {
  let y = year ?? Number(today.slice(0, 4));
  const build = () => `${y}-${pad(month)}-${pad(day)}`;
  if (!year && build() > today) y -= 1;
  const date = build();
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

/** Explicit dates in the order written: ISO, "12 March", "March 12". */
function explicitDates(text: string, today: string): string[] {
  const found: Array<{ at: number; date: string | null }> = [];
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) found.push({ at: m.index, date: dayOfMonth(Number(m[3]), Number(m[2]), today, Number(m[1])) });
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH}\\b(?:\\s+(\\d{4}))?`, "g")))
    found.push({ at: m.index, date: dayOfMonth(Number(m[1]), monthNumber(m[2]), today, m[3] ? Number(m[3]) : undefined) });
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "g")))
    found.push({ at: m.index, date: dayOfMonth(Number(m[2]), monthNumber(m[1]), today, m[3] ? Number(m[3]) : undefined) });
  return found
    .sort((a, b) => a.at - b.at)
    .map((f) => f.date)
    .filter((d): d is string => d !== null);
}

export function resolveDateRange(question: string, today: string): ResolvedRange | null {
  const q = question.toLowerCase();
  const range = (from: string, to: string, label: string, assumed?: boolean): ResolvedRange => ({ from, to, label, ...(assumed ? { assumed } : {}) });
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));

  const dates = explicitDates(q, today);
  if (dates.length >= 2) {
    const [from, to] = [dates[0], dates[1]].sort();
    return range(from, to, `${from} to ${to}`);
  }
  if (dates.length === 1) {
    return /\b(since|from)\b/.test(q) ? range(dates[0], today, `since ${dates[0]}`) : range(dates[0], dates[0], dates[0]);
  }

  const counted = q.match(/\b(?:last|past|previous|pichle|pichlay)\s+(\d{1,3})\s+(day|week|month|din|haft[ea]y?|mahin[ea]y?)/);
  if (counted) {
    const n = Math.max(1, Number(counted[1]));
    const unit = counted[2];
    const days = unit.startsWith("week") || unit.startsWith("haft") ? n * 7 : unit.startsWith("month") || unit.startsWith("mahin") ? n * 30 : n;
    return range(addDays(today, -(days - 1)), today, `the last ${days} days`);
  }

  const monday = weekStart(today);
  if (/\b(last|previous|pichle|pichlay|guzashta)\s+(week|haft[ea]y?)\b/.test(q)) return range(addDays(monday, -7), addDays(monday, -1), "last week");
  if (/\b(this|current|is)\s+(week|haft[ea]y?)\b/.test(q)) return range(monday, today, "this week");
  if (/\b(last|previous|pichle|pichlay|guzashta)\s+(month|mahin[ea]y?)\b/.test(q)) {
    const m = monthRange(month === 1 ? year - 1 : year, month === 1 ? 12 : month - 1);
    return range(m.from, m.to, "last month");
  }
  if (/\b(this|current|is)\s+(month|mahin[ea]y?)\b/.test(q)) return range(`${today.slice(0, 7)}-01`, today, "this month");
  if (/\b(this year|earlier this year|is saal)\b/.test(q)) return range(`${year}-01-01`, today, "this year");
  if (/\b(last year|pichle saal)\b/.test(q)) return range(`${year - 1}-01-01`, `${year - 1}-12-31`, "last year");

  if (/\b(day before yesterday|parso|parson)\b/.test(q)) return range(addDays(today, -2), addDays(today, -2), "the day before yesterday");
  if (/\b(yesterday|kal)\b/.test(q)) return range(addDays(today, -1), addDays(today, -1), "yesterday");
  if (/\b(today|aaj|aj)\b/.test(q)) return range(today, today, "today");

  const weekday = q.match(new RegExp(`\\b(since|on|last)\\s+(${WEEKDAYS.join("|")})\\b`));
  if (weekday) {
    const wanted = WEEKDAYS.indexOf(weekday[2]);
    const current = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
    const day = addDays(today, -((current - wanted + 7) % 7 || (weekday[1] === "last" ? 7 : 0)));
    return weekday[1] === "since" ? range(day, today, `since ${weekday[2]}`) : range(day, day, day);
  }

  // "in March", "during May" (a bare "may" is a verb far more often than a month).
  const named = q.match(new RegExp(`\\b(?:in|during|for)\\s+${MONTH}\\b(?:\\s+(\\d{4}))?`));
  if (named) {
    const wanted = monthNumber(named[1]);
    const m = monthRange(named[2] ? Number(named[2]) : wanted > month ? year - 1 : year, wanted);
    return range(m.from, m.to < today ? m.to : today, `${MONTHS[wanted - 1].replace(/^./, (c) => c.toUpperCase())} ${m.from.slice(0, 4)}`);
  }

  if (/\b(recently|recent|lately|haal hi)\b/.test(q)) return range(addDays(today, -6), today, "the last 7 days", true);
  return null;
}
