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

/** `YYYY-MM-DD` for `date` in `timeZone`. */
export function localDateString(date: Date, timeZone = "UTC"): string {
  const p = parts(date, isValidTimeZone(timeZone) ? timeZone : "UTC");
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}
