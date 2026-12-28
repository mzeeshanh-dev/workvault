"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { CHART_INK, SERIES_COLORS } from "@/components/charts/palette";

export interface ChartPoint {
  date: string;
  value: number;
}

export interface LineSeries {
  key: string;
  label: string;
  points: ChartPoint[];
}

const PAD = { top: 12, right: 12, bottom: 24, left: 40 };

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag * 4 >= v) ?? 10;
  return step * mag * 4;
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/**
 * Daily line chart (up to three series, one y-axis). 2px lines, recessive grid, a crosshair
 * tooltip on hover/touch, a legend for two or more series, and a table view for screen
 * readers and anyone who prefers numbers.
 */
export function LineChart({
  series,
  height = 200,
  valueLabel = (v: number) => v.toLocaleString(),
  area = series.length === 1,
  "aria-label": ariaLabel,
}: {
  series: LineSeries[];
  height?: number;
  valueLabel?: (v: number) => string;
  area?: boolean;
  "aria-label": string;
}) {
  const shown = series.slice(0, SERIES_COLORS.length);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);
  const gradId = useId().replace(/:/g, "");

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.floor(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dates = shown[0]?.points.map((p) => p.date) ?? [];
  const n = dates.length;
  const max = useMemo(() => niceMax(Math.max(0, ...shown.flatMap((s) => s.points.map((p) => p.value)))), [shown]);
  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(innerW / 70))));

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * width;
    const i = n <= 1 ? 0 : Math.round(((px - PAD.left) / innerW) * (n - 1));
    setHover(Math.min(Math.max(i, 0), n - 1));
  };

  if (n === 0) return <p className="py-8 text-center text-xs text-foreground-subtle">No data yet.</p>;

  return (
    <figure className="min-w-0 space-y-2">
      {shown.length > 1 && (
        <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
          {shown.map((s, i) => (
            <span key={s.key} className="inline-flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded" style={{ background: SERIES_COLORS[i] }} aria-hidden />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
      <div ref={wrapRef} className="relative w-full min-w-0">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ height }}
          role="img"
          aria-label={ariaLabel}
          className="block w-full touch-none select-none"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={SERIES_COLORS[0]} stopOpacity={0.22} />
              <stop offset="100%" stopColor={SERIES_COLORS[0]} stopOpacity={0} />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={CHART_INK.grid} strokeWidth={1} />
              <text x={PAD.left - 6} y={y(t)} dy="0.32em" textAnchor="end" fontSize={10} fill={CHART_INK.axis}>
                {compact.format(t)}
              </text>
            </g>
          ))}
          {dates.map((d, i) =>
            i % labelEvery === 0 || i === n - 1 ? (
              <text key={d} x={x(i)} y={height - 6} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize={10} fill={CHART_INK.axis}>
                {shortDate(d)}
              </text>
            ) : null
          )}
          {area && shown[0] && (
            <path
              d={`M${x(0)},${y(0)} ${shown[0].points.map((p, i) => `L${x(i)},${y(p.value)}`).join(" ")} L${x(n - 1)},${y(0)} Z`}
              fill={`url(#${gradId})`}
            />
          )}
          {shown.map((s, si) => (
            <path
              key={s.key}
              d={s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.value)}`).join(" ")}
              fill="none"
              stroke={SERIES_COLORS[si]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + innerH} stroke={CHART_INK.axis} strokeWidth={1} strokeDasharray="3 3" />
              {shown.map((s, si) => (
                <circle key={s.key} cx={x(hover)} cy={y(s.points[hover]?.value ?? 0)} r={4.5} fill={SERIES_COLORS[si]} stroke={CHART_INK.surface} strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 min-w-[120px] rounded-md border border-border bg-surface-elevated px-2.5 py-1.5 text-xs shadow-xl"
            style={{ left: Math.min(Math.max(x(hover) + 10, 0), width - 150) }}
          >
            <div className="mb-1 font-medium text-foreground">{shortDate(dates[hover])}</div>
            {shown.map((s, si) => (
              <div key={s.key} className="flex items-center justify-between gap-3 text-foreground-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: SERIES_COLORS[si] }} />
                  {s.label}
                </span>
                <span className="tabular-nums text-foreground">{valueLabel(s.points[hover]?.value ?? 0)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" onClick={() => setShowTable((v) => !v)} className="text-[11px] text-foreground-subtle hover:text-foreground" aria-expanded={showTable}>
        {showTable ? "Hide table" : "View as table"}
      </button>
      {showTable && (
        <div className="chat-scroll max-h-48 overflow-auto rounded border border-border">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-surface-elevated text-foreground-subtle">
              <tr>
                <th className="px-2 py-1 font-medium">Date</th>
                {shown.map((s) => (
                  <th key={s.key} className="px-2 py-1 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((d, i) => (
                <tr key={d} className="border-t border-border">
                  <td className="px-2 py-1">{shortDate(d)}</td>
                  {shown.map((s) => (
                    <td key={s.key} className="px-2 py-1 text-right tabular-nums">
                      {valueLabel(s.points[i]?.value ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
