import React from "react";
import Link from "next/link";
import { CalendarDays, FileSearch, FileText, FolderGit2, NotebookPen, Quote } from "lucide-react";
import type { ChatSource, ChatSourceKind } from "@/lib/api/types";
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

/** The records an answer cited, with project, date, file and location so each claim can be verified. */
export function SourceList({ sources }: { sources: ChatSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="mt-3 space-y-1.5 border-t border-border pt-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">Sources from your records</p>
      <div className="grid gap-1.5 sm:grid-cols-2">
        {sources.map((s) => {
          const { icon: Icon, label } = KIND[s.kind] ?? KIND.project;
          const v = s.verification ? VERIFICATION[s.verification] : undefined;
          return (
            <Link key={s.ref} href={s.href} className="flex gap-2 rounded-md border border-border bg-surface-elevated p-2 text-xs transition hover:border-border-light" data-testid="assistant-source">
              <span className="mt-0.5 rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary">{s.ref}</span>
              <span className="min-w-0 space-y-0.5">
                <span className="flex items-center gap-1 truncate font-medium text-foreground">
                  <Icon className="h-3 w-3 shrink-0 text-foreground-subtle" /> {s.title}
                </span>
                <span className="block truncate text-foreground-subtle">
                  {label} · {s.projectName}
                  {s.date ? ` · work date ${s.date}` : ""}
                  {s.location && !s.title.includes(s.location) ? ` · ${s.location}` : ""}
                </span>
                {v && <Badge tone={v.tone}>{v.label}</Badge>}
                <span className="line-clamp-2 text-foreground-muted">{s.excerpt}</span>
              </span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
