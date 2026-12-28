"use client";

import React from "react";
import Link from "next/link";
import { FolderGit2, RotateCw } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import type { ProgressEntry } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { useRetryEnrichment } from "@/hooks/use-progress";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { EnrichmentBadge } from "@/components/progress/enrichment-badge";
import { WORK_ITEM_LABEL } from "@/components/progress/entry-insights";

/** One entry in a timeline: AI summary when available, otherwise the original note. */
export function EntryCard({ entry, showProject = true, canRetry }: { entry: ProgressEntry; showProject?: boolean; canRetry: boolean }) {
  const toast = useToast();
  const retry = useRetryEnrichment();
  const summary = entry.insights?.summary;

  const onRetry = async () => {
    try {
      const { outcome } = await retry.mutateAsync({ id: entry.id });
      if (outcome.status === "completed") toast.success("Entry structured");
      else toast.error("AI structuring failed again", outcome.message);
    } catch (err) {
      toast.error("Could not retry", errorMessage(err));
    }
  };

  return (
    <article className="rounded-lg border border-border bg-surface p-4 transition hover:border-border-light" data-testid="progress-entry">
      <header className="mb-2 flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
        {showProject && entry.projectName && (
          <Link href={`/projects/${entry.projectId}`} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">
            <FolderGit2 className="h-3.5 w-3.5 text-primary" /> {entry.projectName}
          </Link>
        )}
        {entry.moduleName && <Badge tone="secondary">{entry.moduleName}</Badge>}
        <span title={`Recorded ${formatDateTime(entry.createdAt)}`}>{entry.workDate}</span>
        <EnrichmentBadge status={entry.enrichment.status} stale={entry.enrichment.stale} />
        {entry.tags.map((t) => (
          <Badge key={t}>#{t}</Badge>
        ))}
        <span className="ml-auto flex items-center gap-1">
          {canRetry && (entry.enrichment.status === "failed" || entry.enrichment.status === "pending") && (
            <Button size="sm" variant="ghost" onClick={onRetry} loading={retry.isPending} aria-label="Retry AI structuring">
              <RotateCw className="h-3.5 w-3.5" /> Retry AI
            </Button>
          )}
          <Link href={`/progress/${entry.id}`} className="rounded px-2 py-1 text-primary hover:bg-surface-elevated">
            Details
          </Link>
        </span>
      </header>

      {summary ? (
        <p className="text-sm text-foreground">{summary}</p>
      ) : (
        <p className="whitespace-pre-wrap text-sm text-foreground">{entry.originalInput.length > 600 ? `${entry.originalInput.slice(0, 600)}…` : entry.originalInput}</p>
      )}

      {entry.insights?.workItems?.length ? (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {entry.insights.workItems.slice(0, 6).map((w, i) => (
            <li key={i}>
              <Badge tone={WORK_ITEM_LABEL[w.status].tone}>
                {WORK_ITEM_LABEL[w.status].label}: {w.text.length > 60 ? `${w.text.slice(0, 60)}…` : w.text}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}

      {entry.enrichment.status === "failed" && entry.enrichment.error && <p className="mt-2 text-xs text-danger">{entry.enrichment.error}</p>}
    </article>
  );
}
