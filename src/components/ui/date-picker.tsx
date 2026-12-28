"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { addDays } from "@/lib/time/timezone";
import { todayLocal } from "@/lib/time/periods";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function formatLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** `YYYY-MM` + n months. */
function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/** The same day of month in `month`, clamped to its last day (31 Mar → 28/29 Feb). */
function sameDayIn(month: string, day: number): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** The 6×7 grid (Monday first) for a `YYYY-MM` month. */
function monthGrid(month: string): string[] {
  const first = `${month}-01`;
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = addDays(first, -dow);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export interface DatePickerProps {
  /** `YYYY-MM-DD` or "" (nothing selected). */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  id?: string;
  placeholder?: string;
  /** Shows a clear button and a "Clear" action (for optional filters). */
  clearable?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/**
 * Themed date picker replacing the browser's native control: a button showing the date, and a
 * calendar popover (Monday first) with month navigation, Today / Clear, min/max limits and full
 * keyboard support (arrows, Home/End, PageUp/PageDown, Enter, Escape).
 */
export function DatePicker({ value, onChange, min, max, id, placeholder = "Pick a date", clearable, disabled, className, "aria-label": ariaLabel }: DatePickerProps) {
  const today = useMemo(() => todayLocal(), []);
  const selected = ISO.test(value) ? value : "";
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((selected || today).slice(0, 7));
  const [focus, setFocus] = useState(selected || today);
  const [alignRight, setAlignRight] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  const outOfRange = (d: string) => (!!min && d < min) || (!!max && d > max);

  const openPicker = () => {
    if (disabled) return;
    const start = selected || (max && today > max ? max : today);
    setMonth(start.slice(0, 7));
    setFocus(start);
    const rect = rootRef.current?.getBoundingClientRect();
    if (rect) {
      setAlignRight(rect.left + 288 > window.innerWidth - 8);
      // Open upward when the calendar (~340px) does not fit below and there is more room above.
      const below = window.innerHeight - rect.bottom;
      setDropUp(below < 340 && rect.top > below);
    }
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const pick = (d: string) => {
    if (outOfRange(d)) return;
    onChange(d);
    close();
  };

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // Keep keyboard focus on the focused day.
  useEffect(() => {
    if (open) gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focus}"]`)?.focus();
  }, [open, focus, month]);

  const moveFocus = (d: string) => {
    setFocus(d);
    if (d.slice(0, 7) !== month) setMonth(d.slice(0, 7));
  };

  const onGridKey = (e: React.KeyboardEvent) => {
    const moves: Record<string, () => string> = {
      ArrowLeft: () => addDays(focus, -1),
      ArrowRight: () => addDays(focus, 1),
      ArrowUp: () => addDays(focus, -7),
      ArrowDown: () => addDays(focus, 7),
      Home: () => addDays(focus, -((new Date(`${focus}T00:00:00Z`).getUTCDay() + 6) % 7)),
      End: () => addDays(focus, 6 - ((new Date(`${focus}T00:00:00Z`).getUTCDay() + 6) % 7)),
      PageUp: () => sameDayIn(shiftMonth(focus.slice(0, 7), -1), Number(focus.slice(8))),
      PageDown: () => sameDayIn(shiftMonth(focus.slice(0, 7), 1), Number(focus.slice(8))),
    };
    if (moves[e.key]) {
      e.preventDefault();
      moveFocus(moves[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(focus);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  const days = monthGrid(month);
  const [y, m] = month.split("-").map(Number);
  const prevDisabled = !!min && `${shiftMonth(month, -1)}-31` < min;
  const nextDisabled = !!max && `${shiftMonth(month, 1)}-01` > max;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-value={selected}
        onClick={() => (open ? close() : openPicker())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            openPicker();
          }
        }}
        className={cn(
          "flex h-9 w-full items-center gap-2 rounded-md border bg-surface-elevated px-3 text-left text-sm outline-none transition focus-visible:border-primary focus-visible:ring-1 focus-visible:ring-primary/60 disabled:opacity-60",
          open ? "border-primary" : "border-border hover:border-border-light"
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
        <span className={cn("flex-1 truncate", selected ? "text-foreground" : "text-foreground-subtle")}>{selected ? formatLabel(selected) : placeholder}</span>
        {clearable && selected && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Clear date"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="rounded p-0.5 text-foreground-subtle hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className={cn(
            "absolute z-50 w-72 rounded-lg border border-border bg-surface-elevated p-3 shadow-2xl",
            alignRight ? "right-0" : "left-0",
            dropUp ? "bottom-full mb-1.5" : "top-full mt-1.5"
          )}
          data-no-ripple
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={prevDisabled} aria-label="Previous month" className="rounded p-1.5 text-foreground-muted hover:bg-surface hover:text-foreground disabled:opacity-30">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span id={titleId} className="text-sm font-semibold text-foreground" aria-live="polite">
              {MONTHS[m - 1]} {y}
            </span>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={nextDisabled} aria-label="Next month" className="rounded p-1.5 text-foreground-muted hover:bg-surface hover:text-foreground disabled:opacity-30">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-semibold uppercase tracking-wider text-foreground-subtle" aria-hidden>
            {WEEKDAYS.map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>
          <div ref={gridRef} role="grid" aria-labelledby={titleId} className="grid grid-cols-7 gap-0.5" onKeyDown={onGridKey}>
            {days.map((d) => {
              const inMonth = d.slice(0, 7) === month;
              const isSelected = d === selected;
              const isToday = d === today;
              const blocked = outOfRange(d);
              return (
                <button
                  key={d}
                  type="button"
                  role="gridcell"
                  data-date={d}
                  tabIndex={d === focus ? 0 : -1}
                  disabled={blocked}
                  aria-selected={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  aria-label={formatLabel(d)}
                  onClick={() => pick(d)}
                  className={cn(
                    "relative flex h-9 items-center justify-center rounded-md text-sm tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70",
                    isSelected ? "bg-primary font-semibold text-white" : inMonth ? "text-foreground hover:bg-surface" : "text-foreground-subtle/60 hover:bg-surface",
                    blocked && "cursor-not-allowed opacity-30 hover:bg-transparent",
                    isToday && !isSelected && "font-semibold text-primary"
                  )}
                >
                  {Number(d.slice(8))}
                  {isToday && <span className={cn("absolute bottom-1 h-1 w-1 rounded-full", isSelected ? "bg-white" : "bg-primary")} aria-hidden />}
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between border-t border-border pt-2">
            <button type="button" onClick={() => pick(today)} disabled={outOfRange(today)} className="rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-40">
              Today
            </button>
            {clearable ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  close();
                }}
                className="rounded px-2 py-1 text-xs text-foreground-muted hover:bg-surface hover:text-foreground"
              >
                Clear
              </button>
            ) : (
              <span className="text-[10px] text-foreground-subtle">←↑→↓ · Enter</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
