import { isValidTimeZone } from "@/lib/time/timezone";

export type DayPart = "morning" | "afternoon" | "evening" | "night";

export interface Greeting {
  part: DayPart;
  text: string;
  emoji: string;
  /** Local time in the zone, e.g. "2:05 PM". */
  time: string;
}

/** The hour (0–23) at `now` in `timeZone` (falls back to UTC for an unknown zone). */
export function hourIn(timeZone: string, now = new Date()): number {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const hour = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: zone }).format(now);
  return Number(hour) % 24;
}

/** 5–11 morning, 12–16 afternoon, 17–20 evening, 21–4 night. */
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

const COPY: Record<DayPart, { text: string; emoji: string }> = {
  morning: { text: "Good morning", emoji: "☀️" },
  afternoon: { text: "Good afternoon", emoji: "🌤️" },
  evening: { text: "Good evening", emoji: "🌇" },
  night: { text: "Working late", emoji: "🌙" },
};

/** A greeting for the user's own time zone (Settings → Account), not the server's. */
export function greetingFor(timeZone: string, now = new Date()): Greeting {
  const part = dayPart(hourIn(timeZone, now));
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  return { part, ...COPY[part], time: new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone }).format(now) };
}
