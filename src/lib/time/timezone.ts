/** Calendar-day helpers in an IANA time zone (used for the 12:00 AM daily quota reset and progress dates). */

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function parts(date: Date, timeZone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out: Record<string, number> = {};
  for (const p of fmt.formatToParts(date)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

/** Milliseconds the zone is ahead of UTC at `date`. */
function offsetMs(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Midnight (00:00) of the current day in `timeZone`, and the next midnight. */
export function dayBounds(now: Date, timeZone = "UTC"): { start: Date; end: Date } {
  const tz = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const p = parts(now, tz);
  const startGuess = Date.UTC(p.year, p.month - 1, p.day) - offsetMs(now, tz);
  const endLocal = Date.UTC(p.year, p.month - 1, p.day + 1);
  const end = endLocal - offsetMs(new Date(endLocal), tz);
  return { start: new Date(startGuess), end: new Date(end) };
}

/**
 * UTC instant of wall-clock time `hh:mm` on calendar date `YYYY-MM-DD` in `timeZone`
 * (handles DST: the offset is taken at the resulting instant).
 */
export function zonedDateTimeToUtc(date: string, time: string, timeZone = "UTC"): Date {
  const tz = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const asUtc = Date.UTC(y, m - 1, d, hh, mm);
  const firstGuess = asUtc - offsetMs(new Date(asUtc), tz);
  return new Date(asUtc - offsetMs(new Date(firstGuess), tz));
}

/**
 * UTC bounds `[start, end)` covering local calendar dates `from`..`to` (inclusive) in `timeZone`.
 */
export function dateRangeBounds(from: string, to: string, timeZone = "UTC"): { start: Date; end: Date } {
  const next = new Date(`${to}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return { start: zonedDateTimeToUtc(from, "00:00", timeZone), end: zonedDateTimeToUtc(next.toISOString().slice(0, 10), "00:00", timeZone) };
}

/** Adds `days` to a `YYYY-MM-DD` date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ISO week start (Monday) of a `YYYY-MM-DD` date. */
export function weekStart(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -dow);
}

/** `YYYY-MM-DD` for `date` in `timeZone`. */
export function localDateString(date: Date, timeZone = "UTC"): string {
  const p = parts(date, isValidTimeZone(timeZone) ? timeZone : "UTC");
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
