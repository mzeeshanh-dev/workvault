"use client";

import React, { useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronDown, FileSearch, FileText, FolderGit2, NotebookPen, Quote } from "lucide-react";
import type { ChatSource, ChatSourceKind } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/feedback";

const KIND: Record<ChatSourceKind, { icon: React.ComponentType<{ className?: string }>; label: string }> = {
  progress: { icon: CalendarDays, label: "Daily progress entry" },
  knowledge: { icon: FileSearch, label: "Document knowledge" },
  document_chunk: { icon: Quote, label: "Document text" },
  file: { icon: FileText, label: "Uploaded file" },
  note: { icon: NotebookPen, label: "Project note" },
  project: { icon: FolderGit2, label: "Project profile" },
};

const VERIFICATION: Record<string, { label: string; tone: "success" | "neutral" | "warning" }> = {
  documented_claim: { label: "documented as done", tone: "success" },
  stated: { label: "stated", tone: "neutral" },
  intent: { label: "planned / proposed", tone: "warning" },
  uncertain: { label: "uncertain", tone: "warning" },
};

/**
 * The records an answer cited. Compact by default (one line per source: reference, title,
 * type, project, date) so short answers stay short; "Show excerpts" opens the quoted text.
 */
export function SourceList({ sources }: { sources: ChatSource[] }) {
  const [open, setOpen] = useState(false);
  if (!sources.length) return null;
  return (
    <div className="mt-3 rounded-lg border border-border bg-surface-subtle/60">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <p className="text-[10px] font-medium uppercase tracking-wider text-foreground-subtle">
          {sources.length} {sources.length === 1 ? "source" : "sources"} from your records
        </p>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-foreground-muted hover:text-foreground">
          {open ? "Hide excerpts" : "Show excerpts"}
          <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <ul className="divide-y divide-border">
        {sources.map((s) => {
          const { icon: Icon, label } = KIND[s.kind] ?? KIND.project;
          const v = s.verification ? VERIFICATION[s.verification] : undefined;
          return (
            <li key={s.ref}>
              <Link href={s.href} className="group block px-3 py-1.5 text-xs transition hover:bg-surface-elevated/60" data-testid="assistant-source">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">{s.ref}</span>
                  <Icon className="h-3 w-3 shrink-0 text-foreground-subtle" />
                  <span className="min-w-0 truncate font-medium text-foreground group-hover:underline">{s.title}</span>
                  <span className="hidden min-w-0 shrink truncate text-foreground-subtle sm:inline">
                    {label} · {s.projectName}
                    {s.date ? ` · ${s.date}` : ""}
                    {s.location && !s.title.includes(s.location) ? ` · ${s.location}` : ""}
                  </span>
                  {v && <Badge tone={v.tone}>{v.label}</Badge>}
                </span>
                <span className="mt-0.5 block truncate pl-8 text-[11px] text-foreground-subtle sm:hidden">
                  {label} · {s.projectName}
                  {s.date ? ` · ${s.date}` : ""}
                </span>
                {open && s.excerpt && <span className="mt-1 block pl-8 text-[11px] leading-relaxed text-foreground-muted">{s.excerpt}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
