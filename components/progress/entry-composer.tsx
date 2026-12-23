"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CalendarDays, Plus, Sparkles, X } from "lucide-react";
import { ApiError, api, errorMessage } from "@/lib/api/client";
import type { ProgressColumn, ProgressEntryView, ProgressReportView, ProgressSummaryResult } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form";
import { Alert, Badge, Spinner } from "@/components/ui/feedback";
import { Card } from "@/components/ui/layout";

export interface EntryDraft {
  date: string;
  values: Record<string, string>;
  originalValues: Record<string, string>;
  details?: ProgressEntryView["details"];
}

const STATUS_LABEL = { completed: "Completed", in_progress: "In progress", blocked: "Blocked", planned: "Planned" } as const;

export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function SelectField({ column, value, onChange, onEnter }: { column: ProgressColumn; value: string; onChange: (v: string) => void; onEnter: () => void }) {
  const [adding, setAdding] = useState(false);
  const [newValue, setNewValue] = useState("");
  const options = value && !column.options.includes(value) ? [...column.options, value] : column.options;

  if (adding || options.length === 0) {
    return (
      <div className="flex gap-1">
        <Input
          aria-label={adding ? `${column.label} (new value)` : column.label}
          autoFocus={adding}
          value={adding ? newValue : value}
          placeholder={`Type a ${column.label.toLowerCase()}`}
          onChange={(e) => (adding ? setNewValue(e.target.value) : onChange(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (adding && newValue.trim()) {
                onChange(newValue.trim());
                setAdding(false);
                setNewValue("");
              }
              onEnter();
            }
            if (e.key === "Escape" && adding) setAdding(false);
          }}
        />
        {adding && (
          <Button size="icon" variant="ghost" aria-label="Cancel new value" onClick={() => setAdding(false)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <Select
      aria-label={column.label}
      value={value}
      onChange={(e) => (e.target.value === "__new__" ? setAdding(true) : onChange(e.target.value))}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onEnter();
        }
      }}
    >
      <option value="">Select {column.label.toLowerCase()}…</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
      <option value="__new__">＋ Add new…</option>
    </Select>
  );
}

/**
 * Entry composer: Date (defaults to today) → each column in order (Enter moves to the next) →
 * description in the user's own words → optional AI summary (preview, accept or discard) → Save.
 */
export function EntryComposer({
  report,
  initial,
  onSave,
  onCancel,
  saving,
}: {
  report: ProgressReportView;
  initial?: EntryDraft;
  onSave: (draft: EntryDraft) => void;
  onCancel?: () => void;
  saving?: boolean;
}) {
  const [draft, setDraft] = useState<EntryDraft>(initial ?? { date: todayLocal(), values: {}, originalValues: {} });
  const [ai, setAi] = useState<{ column: string; loading: boolean; result?: ProgressSummaryResult; error?: { message: string; code?: string } } | null>(null);
  const fieldRefs = useRef<Array<HTMLElement | null>>([]);

  useEffect(() => {
    if (initial) setDraft(initial);
  }, [initial]);

  const focusField = (i: number) => {
    const el = fieldRefs.current[i];
    const target = el?.querySelector<HTMLElement>("input, select, textarea") ?? el;
    target?.focus();
  };

  const set = (key: string, v: string) => setDraft((d) => ({ ...d, values: { ...d.values, [key]: v } }));

  const summarize = async (column: ProgressColumn) => {
    const text = draft.values[column.key]?.trim();
    if (!text) return;
    setAi({ column: column.key, loading: true });
    try {
      const context = Object.fromEntries(Object.entries(draft.values).filter(([k]) => k !== column.key));
      const result = await api<ProgressSummaryResult>("/api/v1/ai/progress-summary", { method: "POST", body: { reportId: report._id, text, context } });
      setAi({ column: column.key, loading: false, result });
    } catch (err) {
      setAi({ column: column.key, loading: false, error: { message: errorMessage(err, "AI summary failed"), code: err instanceof ApiError ? err.code : undefined } });
    }
  };

  const acceptSummary = () => {
    if (!ai?.result) return;
    const r = ai.result;
    setDraft((d) => ({
      ...d,
      values: { ...d.values, [ai.column]: r.summary },
      originalValues: { ...d.originalValues, [ai.column]: d.originalValues[ai.column] ?? r.original },
      details: { activity: r.activity, outcome: r.outcome, status: r.status, blockers: r.blockers, nextSteps: r.nextSteps },
    }));
    setAi(null);
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    onSave(draft);
  };

  const columns = report.columns;

  return (
    <Card className="p-4" data-testid="entry-composer">
      <form
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(e);
        }}
        className="space-y-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1 text-xs" ref={(el) => { fieldRefs.current[0] = el; }}>
            <span className="flex items-center gap-1 font-medium text-foreground-muted">
              <CalendarDays className="h-3.5 w-3.5" /> Date
            </span>
            <Input
              type="date"
              aria-label="Date"
              required
              value={draft.date}
              max="2100-12-31"
              onChange={(e) => setDraft((d) => ({ ...d, date: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  focusField(1);
                }
              }}
            />
          </label>
          {columns
            .filter((c) => c.kind !== "longtext")
            .map((c) => {
              const i = columns.indexOf(c) + 1;
              return (
                <div key={c.key} className="space-y-1 text-xs" ref={(el) => { fieldRefs.current[i] = el; }}>
                  <span className="font-medium text-foreground-muted">{c.label}</span>
                  {c.kind === "select" ? (
                    <SelectField column={c} value={draft.values[c.key] ?? ""} onChange={(v) => set(c.key, v)} onEnter={() => focusField(i + 1)} />
                  ) : (
                    <Input
                      aria-label={c.label}
                      value={draft.values[c.key] ?? ""}
                      onChange={(e) => set(c.key, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          focusField(i + 1);
                        }
                      }}
                    />
                  )}
                </div>
              );
            })}
        </div>

        {columns
          .filter((c) => c.kind === "longtext")
          .map((c) => {
            const i = columns.indexOf(c) + 1;
            const busy = ai?.column === c.key && ai.loading;
            return (
              <div key={c.key} className="space-y-1.5" ref={(el) => { fieldRefs.current[i] = el; }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground-muted">
                    {c.label} <span className="font-normal text-foreground-subtle">— in your own words</span>
                  </span>
                  {c.aiSummarize && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => summarize(c)}
                      loading={busy}
                      disabled={!draft.values[c.key]?.trim()}
                      data-tip="Rewrite in professional corporate wording"
                      data-tip-end=""
                    >
                      <Sparkles className="h-3.5 w-3.5 text-primary" /> AI summarize
                    </Button>
                  )}
                </div>
                <Textarea
                  aria-label={c.label}
                  rows={4}
                  value={draft.values[c.key] ?? ""}
                  onChange={(e) => set(c.key, e.target.value)}
                  placeholder="e.g. today i fixed the login refresh token issue, tested logout, some edge cases still left"
                />
                {draft.originalValues[c.key] && draft.originalValues[c.key] !== draft.values[c.key] && (
                  <p className="text-[11px] text-foreground-subtle">
                    AI-polished. Original: “{draft.originalValues[c.key].slice(0, 160)}
                    {draft.originalValues[c.key].length > 160 ? "…" : ""}”{" "}
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() =>
                        setDraft((d) => {
                          const { [c.key]: original, ...rest } = d.originalValues;
                          return { ...d, values: { ...d.values, [c.key]: original }, originalValues: rest, details: undefined };
                        })
                      }
                    >
                      Restore original
                    </button>
                  </p>
                )}

                {ai?.column === c.key && !ai.loading && (ai.result || ai.error) && (
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-3" data-testid="ai-progress-summary">
                    {ai.error ? (
                      <Alert tone="danger" title="No changes were made">
                        {ai.error.message}
                        {ai.error.code === "NO_GROQ_CREDENTIALS" && (
                          <>
                            {" "}
                            <Link href="/settings?tab=ai" className="text-primary hover:underline">
                              Add a Groq key
                            </Link>
                          </>
                        )}
                      </Alert>
                    ) : (
                      ai.result && (
                        <div className="space-y-2 text-sm">
                          <p className="text-xs font-medium text-foreground-muted">Professional summary (review before using)</p>
                          <Textarea
                            aria-label="AI summary"
                            rows={3}
                            value={ai.result.summary}
                            onChange={(e) => setAi((a) => (a?.result ? { ...a, result: { ...a.result, summary: e.target.value } } : a))}
                          />
                          <div className="flex flex-wrap gap-1.5 text-[11px]">
                            <Badge tone="secondary">Status: {STATUS_LABEL[ai.result.status]}</Badge>
                            {ai.result.activity && <Badge>Activity: {ai.result.activity}</Badge>}
                            {ai.result.blockers.map((b) => (
                              <Badge key={b} tone="danger">
                                Blocker: {b}
                              </Badge>
                            ))}
                            {ai.result.nextSteps.map((n) => (
                              <Badge key={n} tone="warning">
                                Next: {n}
                              </Badge>
                            ))}
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button size="sm" onClick={() => setAi(null)}>
                              Discard
                            </Button>
                            <Button size="sm" variant="primary" onClick={acceptSummary}>
                              Use this wording
                            </Button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
                {busy && (
                  <p className="flex items-center gap-2 text-xs text-foreground-muted">
                    <Spinner className="h-3 w-3 text-primary" /> Summarizing…
                  </p>
                )}
              </div>
            );
          })}

        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-foreground-subtle">Enter moves to the next field · Ctrl+Enter saves</span>
          <div className="flex gap-2">
            {onCancel && <Button onClick={onCancel}>Cancel</Button>}
            <Button type="submit" variant="primary" loading={saving}>
              <Plus className="h-3.5 w-3.5" /> {initial ? "Save changes" : "Add entry"}
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
