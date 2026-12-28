"use client";

import React, { useRef, useState } from "react";
import { CheckCircle2, Loader2, Upload, X, XCircle } from "lucide-react";
import { cn, formatBytes } from "@/lib/utils";
import { useFileUpload, useStorageStatus, UploadProgress } from "@/hooks/use-files";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Card } from "@/components/ui/layout";

const STAGE_LABEL: Record<UploadProgress["stage"], string> = {
  hashing: "Preparing…",
  uploading: "Uploading",
  verifying: "Verifying upload…",
  processing: "Extracting text and knowledge…",
  done: "Done",
  error: "Failed",
};

function UploadRow({ upload, onDismiss }: { upload: UploadProgress; onDismiss: () => void }) {
  const busy = upload.stage !== "done" && upload.stage !== "error";
  return (
    <li className="flex items-center gap-3 rounded-md border border-border bg-surface-elevated px-3 py-2 text-xs" data-testid="upload-row">
      {busy ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : upload.stage === "done" ? <CheckCircle2 className="h-4 w-4 text-success" /> : <XCircle className="h-4 w-4 text-danger" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-foreground">{upload.name}</span>
        <span className={cn("block truncate", upload.stage === "error" ? "text-danger" : "text-foreground-subtle")}>
          {upload.message ?? `${STAGE_LABEL[upload.stage]}${upload.stage === "uploading" ? ` ${upload.progress}%` : ""}`}
        </span>
      </span>
      {!busy && (
        <button onClick={onDismiss} aria-label="Dismiss" className="rounded p-1 text-foreground-subtle hover:text-foreground">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}

/** Drop zone + per-file progress for uploads into one project. */
export function UploadPanel({ projectId }: { projectId: string }) {
  const status = useStorageStatus();
  const { uploads, upload, dismiss } = useFileUpload(projectId);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  if (status.data && !status.data.configured) {
    return <Alert tone="warning" title="File storage is not configured">Set the Cloudinary environment variables to enable uploads.</Alert>;
  }

  const accept = status.data?.acceptedExtensions.map((e) => `.${e}`).join(",");
  return (
    <Card className="p-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
        }}
        className={cn("flex flex-col items-center gap-2 rounded-md border border-dashed px-4 py-6 text-center transition", dragging ? "border-primary bg-primary/5" : "border-border")}
      >
        <Upload className="h-6 w-6 text-foreground-subtle" />
        <p className="text-sm text-foreground">Drop project documents here</p>
        <p className="text-xs text-foreground-subtle">
          PDF, Word (.docx), Excel (.xlsx), CSV, Markdown, text{status.data ? ` · up to ${formatBytes(status.data.maxBytes, 0)}` : ""}. Text is extracted and made searchable for Ask AI.
        </p>
        <Button size="sm" variant="primary" onClick={() => inputRef.current?.click()}>
          Choose files
        </Button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={accept}
          className="hidden"
          data-testid="file-input"
          onChange={(e) => {
            if (e.target.files?.length) upload(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {uploads.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {uploads.map((u) => (
            <UploadRow key={u.key} upload={u} onDismiss={() => dismiss(u.key)} />
          ))}
        </ul>
      )}
    </Card>
  );
}
