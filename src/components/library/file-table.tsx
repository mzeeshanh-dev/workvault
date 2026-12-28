"use client";

import React, { useState } from "react";
import { Download, FileSpreadsheet, FileText, Image as ImageIcon, RotateCw, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import type { FileItem } from "@/lib/api/types";
import { cn, formatBytes, formatDateTime } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useDeleteFile, useRetryDeletion, useRetryIngestion } from "@/hooks/use-files";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { IngestionBadge } from "@/components/library/ingestion-badge";

function FileIcon({ extension }: { extension: string }) {
  if (["png", "jpg", "jpeg", "webp"].includes(extension)) return <ImageIcon className="h-4 w-4 text-foreground-subtle" />;
  if (["xlsx", "csv"].includes(extension)) return <FileSpreadsheet className="h-4 w-4 text-success" />;
  return <FileText className="h-4 w-4 text-primary" />;
}

/** File rows with processing state, download, retry and the full deletion lifecycle. */
export function FileTable({ files, highlightId, showProject }: { files: FileItem[]; highlightId?: string; showProject: boolean }) {
  const toast = useToast();
  const { user, canWrite, isWorkspaceAdmin } = useAuth();
  const remove = useDeleteFile();
  const retryDeletion = useRetryDeletion();
  const retryIngestion = useRetryIngestion();
  const [pending, setPending] = useState<FileItem | null>(null);
  const [failedDeletion, setFailedDeletion] = useState<{ id: string; error?: string } | null>(null);

  const download = async (file: FileItem) => {
    try {
      const { url } = await api<{ url: string }>(`/api/v1/files/${file.id}/download`);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error("Download failed", errorMessage(err));
    }
  };

  const reprocess = async (file: FileItem) => {
    try {
      const { outcome } = await retryIngestion.mutateAsync(file.id);
      if (outcome.status === "completed") toast.success("File processed", file.filename);
      else toast.error("Processing did not complete", outcome.message ?? outcome.status);
    } catch (err) {
      toast.error("Could not reprocess", errorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!pending) return;
    const file = pending;
    try {
      const result = await remove.mutateAsync(file.id);
      setPending(null);
      if (result.completed) toast.success("File deleted", `${file.filename} and its extracted knowledge were removed.`);
      else {
        setFailedDeletion({ id: file.id, error: result.error });
        toast.error("Deletion not finished", `${file.filename} is hidden but cleanup failed: ${result.error ?? "unknown error"}. You can retry.`);
      }
    } catch (err) {
      toast.error("Could not delete", errorMessage(err));
    }
  };

  const canModify = (f: FileItem) => canWrite && (isWorkspaceAdmin || f.ownerId === user?.id);

  return (
    <>
      {failedDeletion && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          <span>A deletion did not finish ({failedDeletion.error}). The file is already hidden from search and Ask AI.</span>
          <Button
            size="sm"
            loading={retryDeletion.isPending}
            onClick={async () => {
              const r = await retryDeletion.mutateAsync(failedDeletion.id).catch((err) => ({ completed: false, error: errorMessage(err) }));
              if (r.completed) {
                setFailedDeletion(null);
                toast.success("Deletion completed");
              } else setFailedDeletion({ id: failedDeletion.id, error: r.error });
            }}
          >
            Retry deletion
          </Button>
        </div>
      )}
      <Card className="divide-y divide-border" data-testid="file-table">
        {files.map((f) => (
          <div key={f.id} className={cn("flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center", f.id === highlightId && "bg-primary/5")} data-testid="file-row">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <FileIcon extension={f.extension} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{f.filename}</p>
                <p className="text-xs text-foreground-subtle">
                  {showProject && f.projectName ? `${f.projectName} · ` : ""}
                  {formatBytes(f.size)} · uploaded {formatDateTime(f.createdAt)}
                  {f.ownerName ? ` by ${f.ownerName}` : ""}
                  {f.ingestion.pageCount ? ` · ${f.ingestion.pageCount} pages` : ""}
                </p>
                <div className="mt-1">
                  <IngestionBadge ingestion={f.ingestion} />
                </div>
                {f.ingestion.error && <p className="mt-1 text-xs text-foreground-muted">{f.ingestion.error}</p>}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {canModify(f) && ["failed", "duplicate", "no_text"].includes(f.ingestion.status) && (
                <Button size="sm" variant="ghost" onClick={() => reprocess(f)} loading={retryIngestion.isPending && retryIngestion.variables === f.id}>
                  <RotateCw className="h-3.5 w-3.5" /> Reprocess
                </Button>
              )}
              <Button size="icon" variant="ghost" aria-label={`Download ${f.filename}`} onClick={() => download(f)}>
                <Download className="h-4 w-4" />
              </Button>
              {canModify(f) && (
                <Button size="icon" variant="ghost" aria-label={`Delete ${f.filename}`} onClick={() => setPending(f)}>
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              )}
            </div>
          </div>
        ))}
      </Card>
      <ConfirmDialog
        open={!!pending}
        onClose={() => setPending(null)}
        title="Delete this file?"
        description={
          <>
            <strong>{pending?.filename}</strong> will be removed from Cloudinary, and all text and knowledge extracted from it will stop being used by Ask AI. Your progress entries are not affected.
          </>
        }
        confirmLabel="Delete file"
        loading={remove.isPending}
        onConfirm={confirmDelete}
      />
    </>
  );
}
