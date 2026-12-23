"use client";

import React, { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

function ym(date: string) {
  return { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) - 1 };
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Month calendar where only `available` dates (dates that have entries in the database) can be
 * picked. `min` / `max` further restrict the range (e.g. end date ≥ start date).
 */
export function AvailableDatePicker({
  label,
  available,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  available: string[];
  value: string;
  onChange: (date: string) => void;
  min?: string;
  max?: string;
}) {
  const set = useMemo(() => new Set(available), [available]);
  const start = value || available[available.length - 1] || new Date().toISOString().slice(0, 10);
  const [view, setView] = useState(ym(start));

  const first = new Date(Date.UTC(view.y, view.m, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday first
  const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
  const monthName = first.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const move = (delta: number) => setView((v) => ({ y: v.m + delta < 0 ? v.y - 1 : v.m + delta > 11 ? v.y + 1 : v.y, m: (v.m + delta + 12) % 12 }));

  return (
    <div className="rounded-lg border border-border bg-surface-elevated p-3" aria-label={label} role="group">
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => move(-1)} aria-label="Previous month" data-tip="Previous month" className="rounded p-1 text-foreground-muted hover:bg-surface hover:text-foreground">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-xs font-semibold text-foreground">
          {label}: {monthName}
        </span>
        <button type="button" onClick={() => move(1)} aria-label="Next month" data-tip="Next month" className="rounded p-1 text-foreground-muted hover:bg-surface hover:text-foreground">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-foreground-subtle">
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: offset }).map((_, i) => (
          <span key={`pad-${i}`} />
        ))}
        {Array.from({ length: days }).map((_, i) => {
          const date = iso(view.y, view.m, i + 1);
          const enabled = set.has(date) && (!min || date >= min) && (!max || date <= max);
          const selected = date === value;
          return (
            <button
              key={date}
              type="button"
              disabled={!enabled}
              onClick={() => onChange(date)}
              aria-pressed={selected}
              aria-label={date}
              className={cn(
                "h-8 rounded text-xs tabular-nums transition",
                selected ? "bg-primary font-semibold text-white" : enabled ? "bg-primary/10 font-medium text-foreground hover:bg-primary/25" : "cursor-not-allowed text-foreground-subtle/40"
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[10px] text-foreground-subtle">Highlighted days have entries.</p>
    </div>
  );
}
