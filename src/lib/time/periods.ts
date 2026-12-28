import { addDays, weekStart } from "@/lib/time/timezone";

/** Today as `YYYY-MM-DD` in the browser's local time (what the user sees as "today"). */
export function todayLocal(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export interface Period {
  key: string;
  label: string;
  from: string;
  to: string;
}

function monthStart(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function previousMonthRange(date: string): { from: string; to: string } {
  const to = addDays(monthStart(date), -1);
  return { from: monthStart(to), to };
}

/** One-click report periods, relative to `today`. */
export function reportPeriods(today = todayLocal()): Period[] {
  const thisWeek = weekStart(today);
  const lastMonth = previousMonthRange(today);
  return [
    { key: "today", label: "Today", from: today, to: today },
    { key: "this-week", label: "This week", from: thisWeek, to: today },
    { key: "last-week", label: "Last week", from: addDays(thisWeek, -7), to: addDays(thisWeek, -1) },
    { key: "last-7", label: "Last 7 days", from: addDays(today, -6), to: today },
    { key: "this-month", label: "This month", from: monthStart(today), to: today },
    { key: "last-month", label: "Last month", ...lastMonth },
    { key: "last-30", label: "Last 30 days", from: addDays(today, -29), to: today },
  ];
}

/** Human label for a work date relative to today ("Today", "Yesterday", or the date). */
export function relativeDayLabel(date: string, today = todayLocal()): string {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
