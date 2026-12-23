"use client";

import React, { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { History, RotateCcw } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DocumentDetail, VersionDetail, VersionReason, VersionSummary } from "@/lib/api/types";
import { extractPlainText } from "@/lib/documents/tiptap";
import { formatDateTime, cn } from "@/lib/utils";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Skeleton, Spinner } from "@/components/ui/feedback";

const REASON_LABEL: Record<VersionReason, string> = {
  created: "Created",
  checkpoint: "Autosave checkpoint",
  manual: "Saved manually",
  restore: "Restored",
  before_restore: "Before restore",
};

export function VersionHistory({
  open,
  onClose,
  documentId,
  canRestore,
  beforeRestore,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  documentId: string;
  canRestore: boolean;
  /** Persists pending edits and returns the revision to restore against, or null on failure. */
  beforeRestore: () => Promise<number | null>;
  onRestored: (doc: DocumentDetail) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);

  const versions = useQuery({
    queryKey: queryKeys.documents.versions(documentId),
    queryFn: () => api<VersionSummary[]>(`/api/v1/documents/${documentId}/versions`),
    enabled: open,
    staleTime: 0,
  });

  const active = selected ?? versions.data?.[0]?.versionNumber ?? null;

  const detail = useQuery({
    queryKey: queryKeys.documents.version(documentId, active ?? 0),
    queryFn: () => api<VersionDetail>(`/api/v1/documents/${documentId}/versions/${active}`),
    enabled: open && active !== null,
  });

  const restore = useMutation({
    mutationFn: async () => {
      const revision = await beforeRestore();
      if (revision === null) throw new Error("Your latest edits could not be saved, so the restore was cancelled.");
      return api<DocumentDetail>(`/api/v1/documents/${documentId}/versions/${active}/restore`, {
        method: "POST",
        body: { expectedRevision: revision },
      });
    },
    onSuccess: (doc) => {
      setConfirming(false);
      onRestored(doc);
      onClose();
    },
  });

  return (
    <Dialog open={open} onClose={onClose} size="xl" title="Version history" description="Snapshots are taken when you save manually, every 10 minutes while autosaving, and around restores.">
      {versions.isError ? (
        <Alert tone="danger">{errorMessage(versions.error)}</Alert>
      ) : versions.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-4 md:grid-cols-[260px_1fr]">
          <ul className="max-h-[60vh] space-y-1 overflow-y-auto pr-1" aria-label="Versions">
            {versions.data?.map((v) => (
              <li key={v.versionNumber}>
                <button
                  onClick={() => setSelected(v.versionNumber)}
                  aria-current={active === v.versionNumber}
                  className={cn(
                    "w-full rounded-md border px-3 py-2 text-left transition",
                    active === v.versionNumber ? "border-primary/50 bg-primary/10" : "border-border hover:bg-surface-elevated"
                  )}
                >
                  <span className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-foreground">Version {v.versionNumber}</span>
                    <Badge tone={v.reason === "manual" ? "primary" : "neutral"}>{REASON_LABEL[v.reason]}</Badge>
                  </span>
                  <span className="mt-1 block text-[11px] text-foreground-subtle">
                    {formatDateTime(v.createdAt)} · {v.savedBy?.name ?? "Unknown"} · {v.wordCount} words
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <section className="min-w-0 space-y-3" aria-label="Version preview">
            {detail.isLoading || !detail.data ? (
              <div className="flex h-48 items-center justify-center text-sm text-foreground-muted">
                <Spinner />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">{detail.data.title}</h3>
                    <p className="text-[11px] text-foreground-subtle">
                      Revision {detail.data.revision} · {formatDateTime(detail.data.createdAt)}
                    </p>
                  </div>
                  {canRestore && (
                    <Button onClick={() => setConfirming(true)}>
                      <RotateCcw className="h-3.5 w-3.5" /> Restore this version
                    </Button>
                  )}
                </div>
                <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-surface-elevated p-4 text-sm leading-relaxed text-foreground-muted">
                  {extractPlainText(detail.data.content) || <span className="italic">Empty document</span>}
                </div>
              </>
            )}
          </section>
        </div>
      )}
      {restore.isError && (
        <Alert tone="danger" className="mt-4" title="Restore failed">
          {errorMessage(restore.error)}
        </Alert>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => restore.mutate()}
        loading={restore.isPending}
        tone="primary"
        title={`Restore version ${active}?`}
        description={
          <span className="flex items-start gap-2">
            <History className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            The current content is saved as a snapshot first, so this restore can itself be undone from history.
          </span>
        }
        confirmLabel="Restore"
      />
    </Dialog>
  );
}
