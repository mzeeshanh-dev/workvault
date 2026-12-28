import React from "react";
import { SERIES_COLORS } from "@/components/charts/palette";

export interface BarItem {
  key: string;
  label?: string;
  count: number;
}

/**
 * Ranked horizontal bars (top pages, purposes, devices…). One measure, so one colour; the
 * label and value are text, so the chart reads without colour.
 */
export function BarList({ items, empty = "No data yet.", format = (n: number) => n.toLocaleString() }: { items: BarItem[]; empty?: string; format?: (n: number) => string }) {
  if (items.length === 0) return <p className="py-4 text-center text-xs text-foreground-subtle">{empty}</p>;
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item.key} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-xs" title={`${item.label ?? item.key}: ${format(item.count)}`}>
          <div className="relative h-6 overflow-hidden rounded">
            <div className="absolute inset-y-0 left-0 rounded opacity-30 transition-opacity group-hover:opacity-45" style={{ width: `${(item.count / max) * 100}%`, background: SERIES_COLORS[0] }} />
            <span className="relative block truncate px-2 leading-6 text-foreground">{item.label ?? item.key}</span>
          </div>
          <span className="tabular-nums text-foreground-muted">{format(item.count)}</span>
        </li>
      ))}
    </ul>
  );
}
