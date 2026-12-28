"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarCheck, GitMerge, Send, Sparkles } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import type { ProgressEntry } from "@/lib/api/types";
import { addDays } from "@/lib/time/timezone";
import { relativeDayLabel, todayLocal } from "@/lib/time/periods";
import { SameDayStrategy, useCreateEntry, useSameDayEntry } from "@/hooks/use-progress";
import { usePersistentState } from "@/hooks/use-persistent-state";
import { useProjectModules } from "@/hooks/use-project-options";
import { Button } from "@/components/ui/button";
import { ChipGroup, Segmented } from "@/components/ui/choice";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { Card } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { useToast } from "@/components/ui/toast";
import { DatePicker } from "@/components/ui/date-picker";

const MAX_CHARS = 12_000;
const GENERAL = "__general__";

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `${Date.now()}${Math.random().toString(36).slice(2)}`;
}

/**
 * The daily capture box. Today is preselected, the last project and module are remembered, and
 * a note for a day that already has an entry is merged into it (only new details are added,
 * then the whole note is re-structured by AI). One idempotency key per submission makes
 * double-clicks and retries safe; the note is saved even if AI structuring fails.
 */
export function EntryComposer({ defaultProjectId, onSaved }: { defaultProjectId?: string; onSaved?: (entry: ProgressEntry) => void }) {
  const toast = useToast();
  const create = useCreateEntry();
  const today = useMemo(() => todayLocal(), []);
  const [lastProject, setLastProject] = usePersistentState("progress.lastProject", "");
  const [lastModules, setLastModules] = usePersistentState<Record<string, string>>("progress.lastModules", {});
  const [projectId, setProjectId] = useState(defaultProjectId ?? "");
  const [moduleName, setModuleName] = useState("");
  const [text, setText] = useState("");
  const [workDate, setWorkDate] = useState(today);
  const [tags, setTags] = useState("");
  const [enrich, setEnrich] = useState(true);
  const [strategy, setStrategy] = useState<SameDayStrategy>("merge");
  const [error, setError] = useState<string | null>(null);
  // Same key for every retry of this text; a new one after a successful save.
  const keyRef = useRef(newKey());
  const modules = useProjectModules(projectId);

  useEffect(() => {
    if (defaultProjectId) setProjectId(defaultProjectId);
    else if (!projectId && lastProject) setProjectId(lastProject);
    // Only on first load / when the page's project changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultProjectId, lastProject]);

  // Restore the module last used with this project (if it still exists).
  useEffect(() => {
    const remembered = lastModules[projectId];
    setModuleName(remembered && modules.some((m) => m.name === remembered) ? remembered : "");
  }, [projectId, modules, lastModules]);

  const moduleParam = moduleName && moduleName !== GENERAL ? moduleName : "";
  const sameDay = useSameDayEntry(projectId, workDate, moduleParam);
  const existing = strategy === "separate" ? null : sameDay.data;
  const needsModule = modules.length > 0 && !moduleName;

  const chooseProject = (id: string) => {
    setProjectId(id);
    if (id) setLastProject(id);
  };
  const chooseModule = (name: string) => {
    setModuleName(name);
    if (projectId) setLastModules({ ...lastModules, [projectId]: name });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!projectId) return setError("Choose the project this work belongs to.");
    if (needsModule) return setError("Choose which module this work was for (or General).");
    if (text.trim().length < 3) return setError("Write what you worked on.");
    try {
      const { entry, replayed, sameDay: merged } = await create.mutateAsync({
        projectId,
        originalInput: text.trim(),
        workDate: workDate || undefined,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
        idempotencyKey: keyRef.current,
        enrich,
        moduleName: moduleParam || undefined,
        sameDay: strategy,
      });
      keyRef.current = newKey();
      setText("");
      setTags("");
      setStrategy("merge");
      if (merged?.action === "unchanged") {
        toast.info("Nothing new to add", `Your ${relativeDayLabel(entry.workDate, today).toLowerCase()} entry already has these details.`);
      } else if (entry.enrichment.status === "failed") {
        toast.error("Saved — AI structuring failed", entry.enrichment.error ?? "Your note is safe. Retry from the entry.");
      } else if (merged?.action === "merged") {
        toast.success(`Merged into ${relativeDayLabel(entry.workDate, today)}'s entry`, `${merged.added} new detail${merged.added === 1 ? "" : "s"} added${merged.duplicates ? `, ${merged.duplicates} already there` : ""}. Re-structured with AI.`);
      } else if (merged?.action === "replaced") {
        toast.success("Entry replaced", "The previous text is kept in the entry's history.");
      } else {
        toast.success(replayed ? "Already saved" : "Progress saved", entry.insights?.summary?.slice(0, 120));
      }
      onSaved?.(entry);
    } catch (err) {
      // Nothing was confirmed saved; keep the text and the key so a retry cannot duplicate it.
      setError(errorMessage(err, "Could not save. Your text is still here — try again."));
    }
  };

  const busyLabel = existing ? "Merging & structuring…" : enrich ? "Saving & structuring…" : "Saving…";
  const idleLabel = existing && strategy === "merge" ? "Merge into entry" : existing && strategy === "replace" ? "Replace entry" : "Save progress";

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="space-y-3" aria-label="Record daily progress">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <ProjectSelect value={projectId} onChange={chooseProject} aria-label="Project" />
          <div className="flex items-center gap-2">
            <ChipGroup
              aria-label="Quick date"
              value={workDate === today ? "today" : workDate === addDays(today, -1) ? "yesterday" : ""}
              onChange={(v) => setWorkDate(v === "today" ? today : addDays(today, -1))}
              options={[
                { value: "today", label: "Today" },
                { value: "yesterday", label: "Yesterday" },
              ]}
            />
            <DatePicker value={workDate} max={today} onChange={(d) => setWorkDate(d || today)} aria-label="Work date" className="w-52" />
          </div>
        </div>

        {modules.length > 0 && (
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground-muted">
              Which module was this for?<span className="ml-0.5 text-primary">*</span>
            </span>
            <ChipGroup
              aria-label="Module"
              value={moduleName}
              onChange={chooseModule}
              options={[...modules.map((m) => ({ value: m.name, label: m.name, title: m.description })), { value: GENERAL, label: "General" }]}
            />
          </div>
        )}

        {sameDay.data && (
          <div className="flex flex-col gap-2 rounded-md border border-secondary/40 bg-secondary/10 p-3 text-xs sm:flex-row sm:items-center sm:justify-between" data-testid="same-day-notice">
            <p className="flex items-start gap-2 text-foreground-muted">
              <GitMerge className="mt-0.5 h-4 w-4 shrink-0 text-secondary" />
              <span>
                You already have an entry for <strong className="text-foreground">{relativeDayLabel(workDate, today)}</strong>
                {moduleParam ? ` (${moduleParam})` : ""}.{" "}
                {strategy === "merge" && "Only new details will be added to it, then it's re-structured with AI."}
                {strategy === "replace" && "Its text will be replaced; the old text stays in its history."}
                {strategy === "separate" && "This note will be saved as a separate entry."}{" "}
                <Link href={`/progress/${sameDay.data.id}`} className="text-primary hover:underline">
                  View entry
                </Link>
              </span>
            </p>
            <Segmented
              aria-label="Same-day handling"
              value={strategy}
              onChange={setStrategy}
              options={[
                { value: "merge", label: "Merge" },
                { value: "replace", label: "Replace" },
                { value: "separate", label: "Separate" },
              ]}
            />
          </div>
        )}

        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
          rows={6}
          placeholder="What did you work on today? Write it however you like — e.g. “Fixed the seller credentials mix-up in product sync, reviewed inventory updates…” (English, Urdu or Roman Urdu)"
          aria-label="What you worked on"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
          }}
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-end">
            <Field label="Tags (optional, comma-separated)" htmlFor="entry-tags" className="sm:w-72">
              <Input id="entry-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="backend, bugfix" />
            </Field>
            <label className="flex items-center gap-2 pb-2 text-xs text-foreground-muted">
              <input type="checkbox" checked={enrich} onChange={(e) => setEnrich(e.target.checked)} className="accent-primary" />
              <Sparkles className="h-3.5 w-3.5 text-primary" /> Structure with AI
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden text-[11px] text-foreground-subtle sm:inline">Ctrl+Enter to save</span>
            <span className="text-[11px] tabular-nums text-foreground-subtle">
              {text.length.toLocaleString()} / {MAX_CHARS.toLocaleString()}
            </span>
            <Button type="submit" variant="primary" size="md" loading={create.isPending} disabled={!text.trim() || !projectId}>
              {existing ? <GitMerge className="h-3.5 w-3.5" /> : workDate === today ? <Send className="h-3.5 w-3.5" /> : <CalendarCheck className="h-3.5 w-3.5" />}
              {create.isPending ? busyLabel : idleLabel}
            </Button>
          </div>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </form>
    </Card>
  );
}
