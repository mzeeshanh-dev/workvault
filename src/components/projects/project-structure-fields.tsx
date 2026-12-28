"use client";

import React, { useState } from "react";
import { Check, Lock, Plus, X } from "lucide-react";
import type { ProjectModule } from "@/lib/api/types";
import { MAX_PROJECT_MODULES, REPORT_COLUMNS, ReportColumnKey } from "@/lib/reports/report-columns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";

const SUGGESTED_MODULES = ["Frontend", "Backend", "API", "Database", "Authentication", "Admin panel", "Integrations", "DevOps", "Testing", "UI/UX"];

/**
 * The parts of a project that progress is recorded against. Type a name and press Enter, or
 * add a suggestion in one click.
 */
export function ModulesEditor({ modules, onChange }: { modules: ProjectModule[]; onChange: (modules: ProjectModule[]) => void }) {
  const [draft, setDraft] = useState("");
  const has = (name: string) => modules.some((m) => m.name.toLowerCase() === name.trim().toLowerCase());
  const add = (name: string) => {
    const clean = name.trim().slice(0, 80);
    if (!clean || has(clean) || modules.length >= MAX_PROJECT_MODULES) return;
    onChange([...modules, { name: clean }]);
  };
  const suggestions = SUGGESTED_MODULES.filter((s) => !has(s));

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input
          id="project-modules"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add(draft);
              setDraft("");
            }
          }}
          placeholder="e.g. Payments, Crop dashboard… press Enter"
          maxLength={80}
        />
        <Button
          size="md"
          onClick={() => {
            add(draft);
            setDraft("");
          }}
          disabled={!draft.trim()}
          aria-label="Add module"
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      {modules.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Modules">
          {modules.map((m) => (
            <li key={m.name} className="inline-flex items-center gap-1 rounded-full border border-secondary/50 bg-secondary/10 py-0.5 pl-3 pr-1 text-xs text-secondary">
              {m.name}
              <button type="button" onClick={() => onChange(modules.filter((x) => x.name !== m.name))} className="rounded-full p-0.5 hover:bg-secondary/20" aria-label={`Remove ${m.name}`}>
                <X className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {suggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-foreground-subtle">Quick add:</span>
          {suggestions.slice(0, 8).map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-[11px] text-foreground-muted hover:border-primary hover:text-primary">
              + {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Which columns this project's progress reports show. Date and summary are always included. */
export function ReportColumnsPicker({ value, onChange }: { value: ReportColumnKey[]; onChange: (columns: ReportColumnKey[]) => void }) {
  const toggle = (key: ReportColumnKey) => onChange(value.includes(key) ? value.filter((k) => k !== key) : [...value, key]);
  return (
    <div className="grid gap-1.5 sm:grid-cols-2" role="group" aria-label="Report columns">
      {REPORT_COLUMNS.map((c) => {
        const locked = "locked" in c && c.locked;
        const on = locked || value.includes(c.key);
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={on}
            disabled={locked}
            onClick={() => toggle(c.key)}
            className={cn(
              "flex items-start gap-2 rounded-md border px-2.5 py-2 text-left transition-colors",
              on ? "border-primary/60 bg-primary/10" : "border-border hover:border-border-light",
              locked && "cursor-default opacity-80"
            )}
          >
            <span className={cn("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border", on ? "border-primary bg-primary text-white" : "border-border")}>
              {locked ? <Lock className="h-2.5 w-2.5" /> : on ? <Check className="h-3 w-3" /> : null}
            </span>
            <span>
              <span className="block text-xs font-medium text-foreground">{c.label}</span>
              <span className="block text-[11px] text-foreground-subtle">{c.hint}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
