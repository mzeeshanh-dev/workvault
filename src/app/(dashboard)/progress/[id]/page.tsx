"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, History, Pencil, RotateCw, Sparkles, Trash2 } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useDeleteEntry, useProgressEntry, useProgressVersions, useRetryEnrichment } from "@/hooks/use-progress";
import { Button } from "@/components/ui/button";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, PageHeader, SectionTitle } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { EnrichmentBadge } from "@/components/progress/enrichment-badge";
import { EntryInsights } from "@/components/progress/entry-insights";
import { EntryEditor } from "@/components/progress/entry-editor";

/** One entry: the original note (always), the AI-structured view, edit history and actions. */
export default function ProgressEntryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const { canWrite } = useAuth();
  const { data: entry, isLoading, isError, error } = useProgressEntry(id);
  const retry = useRetryEnrichment();
  const remove = useDeleteEntry();
  const [editing, setEditing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const versions = useProgressVersions(id, showHistory);

  if (isError) return <Alert tone="danger" title="Could not load entry">{errorMessage(error)}</Alert>;
  if (isLoading || !entry) return <Skeleton className="h-96" />;

  const runAi = async (force: boolean) => {
    try {
      const { outcome } = await retry.mutateAsync({ id, force });
      if (outcome.status === "completed") toast.success("Entry structured");
      else if (outcome.status === "busy") toast.success("Already being processed");
      else toast.error("AI structuring failed", outcome.message);
    } catch (err) {
      toast.error("Could not run AI", errorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <Link href="/progress" className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Daily Progress
      </Link>
      <PageHeader
        title={entry.insights?.summary ? entry.insights.summary.slice(0, 90) + (entry.insights.summary.length > 90 ? "…" : "") : `Progress — ${entry.workDate}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Link href={`/projects/${entry.projectId}`} className="text-foreground hover:text-primary">
              {entry.projectName}
            </Link>
            {entry.moduleName && <>· module {entry.moduleName}</>}
            · work date {entry.workDate} ({entry.timezone}) · recorded {formatDateTime(entry.createdAt)}
            <EnrichmentBadge status={entry.enrichment.status} stale={entry.enrichment.stale} />
          </span>
        }
        actions={
          canWrite && (
            <>
              <Button onClick={() => setEditing(true)} disabled={editing}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
              <Button onClick={() => runAi(entry.enrichment.status === "completed")} loading={retry.isPending}>
                {entry.enrichment.status === "completed" ? <Sparkles className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
                {entry.enrichment.status === "completed" ? "Regenerate AI" : "Run AI"}
              </Button>
              <Button variant="danger" onClick={() => setConfirmDelete(true)} aria-label="Delete entry">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          )
        }
      />

      {entry.enrichment.status === "failed" && (
        <Alert tone="warning" title="AI structuring failed — your note is saved">
          {entry.enrichment.error}
        </Alert>
      )}

      <section className="space-y-2">
        <SectionTitle title="Original note" />
        <Card className="p-4">
          {editing ? <EntryEditor entry={entry} onDone={() => setEditing(false)} /> : <p className="whitespace-pre-wrap text-sm leading-relaxed" data-testid="original-note">{entry.originalInput}</p>}
          {!editing && entry.tags.length > 0 && <p className="mt-3 text-xs text-foreground-subtle">Tags: {entry.tags.map((t) => `#${t}`).join(" ")}</p>}
        </Card>
      </section>

      {entry.insights && (
        <section className="space-y-2">
          <SectionTitle icon={Sparkles} title="AI-structured details" action={<span className="text-[11px] text-foreground-subtle">Interpretation of the note above{entry.enrichment.model ? ` · ${entry.enrichment.model}` : ""}</span>} />
          <Card className="p-4">
            <EntryInsights insights={entry.insights} />
          </Card>
        </section>
      )}

      <section className="space-y-2">
        <button onClick={() => setShowHistory((s) => !s)} className="flex items-center gap-2 text-xs text-foreground-muted hover:text-foreground">
          <History className="h-3.5 w-3.5" /> {showHistory ? "Hide" : "Show"} edit history (revision {entry.revision})
        </button>
        {showHistory &&
          (versions.isLoading ? (
            <Skeleton className="h-24" />
          ) : !versions.data?.length ? (
            <p className="text-xs text-foreground-subtle">This entry has not been edited.</p>
          ) : (
            <div className="space-y-2">
              {versions.data.map((v) => (
                <Card key={v.revision} className="p-3 text-xs">
                  <p className="mb-1 text-foreground-subtle">
                    Revision {v.revision} · work date {v.workDate} · replaced {formatDateTime(v.createdAt)}
                  </p>
                  <p className="whitespace-pre-wrap text-foreground-muted">{v.originalInput}</p>
                </Card>
              ))}
            </div>
          ))}
      </section>

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this entry?"
        description="The note, its AI details and its edit history are removed permanently."
        confirmLabel="Delete entry"
        loading={remove.isPending}
        onConfirm={async () => {
          try {
            await remove.mutateAsync(id);
            toast.success("Entry deleted");
            router.push("/progress");
          } catch (err) {
            toast.error("Could not delete", errorMessage(err));
          }
        }}
      />
    </div>
  );
}
