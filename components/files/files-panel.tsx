"use client";

import React, { useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Folder, FolderPlus, Image as ImageIcon, Search, Trash2, Upload } from "lucide-react";
import { api, apiPage, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { FileItem, Ref } from "@/lib/api/types";
import { formatBytes, formatDateTime, cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Alert, EmptyState, Skeleton, Badge } from "@/components/ui/feedback";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Card, Pager } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

interface StorageStatus {
  configured: boolean;
  maxBytes: number;
  allowedMimeTypes: string[];
}

interface UploadIntent {
  fileId: string;
  upload: { url: string; fields: Record<string, string> };
}

/** Browsers often report "" for Markdown/CSV; fall back to the extension. */
const EXTENSION_MIME: Record<string, string> = {
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  txt: "text/plain",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

function mimeOf(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSION_MIME[ext] ?? "application/octet-stream";
}

/** Uploads straight to Cloudinary with the server-issued signature (bytes never touch our API). */
function uploadDirect(intent: UploadIntent, file: File, onProgress: (pct: number) => void): Promise<{ public_id: string; version: number; signature: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(intent.upload.fields)) form.append(k, v);
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", intent.upload.url);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) resolve(body);
        else reject(new Error(body?.error?.message || `Upload failed (HTTP ${xhr.status})`));
      } catch {
        reject(new Error(`Upload failed (HTTP ${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Upload failed: network error"));
    xhr.send(form);
  });
}

function nameOf(ref: Ref | string | undefined): string {
  return ref && typeof ref === "object" ? ref.name : "";
}

/**
 * Project files (with folders and upload) when `projectId` is given; otherwise the workspace
 * Vault listing across all projects.
 */
export function FilesPanel({ projectId }: { projectId?: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canWrite, isWorkspaceAdmin, user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [folderId, setFolderId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [uploads, setUploads] = useState<Array<{ name: string; progress: number; error?: string }>>([]);
  const [pendingDelete, setPendingDelete] = useState<FileItem | null>(null);
  const [folderDialog, setFolderDialog] = useState(false);
  const [folderName, setFolderName] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 300);

  const status = useQuery({ queryKey: queryKeys.files.status, queryFn: () => api<StorageStatus>("/api/v1/files/status"), staleTime: 5 * 60_000 });

  const folders = useQuery({
    queryKey: queryKeys.files.folders(projectId ?? ""),
    queryFn: () => api<{ rootCount: number; folders: Array<{ id: string; name: string; fileCount: number }> }>(`/api/v1/projects/${projectId}/folders`),
    enabled: !!projectId,
  });

  const params = { projectId, folderId, search: debouncedSearch, page };
  const files = useQuery({
    queryKey: queryKeys.files.list(params),
    queryFn: () => apiPage<FileItem>(`/api/v1/files${qs({ projectId, folderId, search: debouncedSearch, page, limit: 20 })}`),
    placeholderData: keepPreviousData,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.files.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    if (projectId) queryClient.invalidateQueries({ queryKey: queryKeys.projects.detail(projectId) });
  };

  const handleFiles = async (list: FileList | null) => {
    if (!list || !projectId) return;
    for (const file of Array.from(list)) {
      const entry = { name: file.name, progress: 0 };
      setUploads((u) => [...u, entry]);
      const update = (patch: Partial<typeof entry> & { error?: string }) =>
        setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, ...patch } : x)));
      try {
        const intent = await api<UploadIntent>(`/api/v1/projects/${projectId}/files`, {
          method: "POST",
          body: { filename: file.name, mimeType: mimeOf(file), size: file.size, folderId: folderId && folderId !== "root" ? folderId : undefined },
        });
        const result = await uploadDirect(intent, file, (progress) => update({ progress }));
        await api(`/api/v1/files/${intent.fileId}/finalize`, {
          method: "POST",
          body: { publicId: result.public_id, version: result.version, signature: result.signature },
        });
        toast.success("File uploaded", file.name);
        setUploads((u) => u.filter((x) => x.name !== file.name));
      } catch (err) {
        update({ error: errorMessage(err) });
        toast.error(`Upload failed: ${file.name}`, errorMessage(err));
      }
    }
    if (inputRef.current) inputRef.current.value = "";
    refresh();
  };

  const download = async (file: FileItem) => {
    try {
      const { url } = await api<{ url: string }>(`/api/v1/files/${file.id}/download`);
      window.location.assign(url);
    } catch (err) {
      toast.error("Download failed", errorMessage(err));
    }
  };

  const deleteMutation = useMutation({
    mutationFn: (file: FileItem) => api<{ storageRemoved: boolean }>(`/api/v1/files/${file.id}`, { method: "DELETE" }),
    onSuccess: (res, file) => {
      toast.success("File deleted", res.storageRemoved ? file.filename : `${file.filename} — storage cleanup will be retried`);
      setPendingDelete(null);
      refresh();
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  const folderMutation = useMutation({
    mutationFn: () => api<{ id: string }>(`/api/v1/projects/${projectId}/folders`, { method: "POST", body: { name: folderName.trim() } }),
    onSuccess: (folder) => {
      setFolderDialog(false);
      setFolderName("");
      setFolderId(folder.id);
      queryClient.invalidateQueries({ queryKey: queryKeys.files.folders(projectId ?? "") });
    },
    onError: (err) => toast.error("Could not create folder", errorMessage(err)),
  });

  const configured = status.data?.configured;
  const items = files.data?.data ?? [];

  return (
    <div className="space-y-4">
      {status.data && !configured && (
        <Alert tone="warning" title="File storage is not configured">
          Uploads need Cloudinary credentials on the server (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Existing files cannot be downloaded until it is configured.
        </Alert>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input aria-label="Search files" placeholder="Search file names…" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} className="pl-8" />
        </div>
        {projectId && canWrite && (
          <div className="flex gap-2">
            <Button onClick={() => setFolderDialog(true)}>
              <FolderPlus className="h-3.5 w-3.5" /> Folder
            </Button>
            <Button variant="primary" disabled={!configured} onClick={() => inputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" /> Upload
            </Button>
            <input
              ref={inputRef}
              type="file"
              multiple
              hidden
              aria-label="Choose files to upload"
              accept={status.data?.allowedMimeTypes.join(",")}
              onChange={(e) => handleFiles(e.target.files)}
              data-testid="file-input"
            />
          </div>
        )}
      </div>

      {projectId && folders.data && (folders.data.folders.length > 0 || folderId) && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Folders">
          {[{ id: "", name: "All files" }, { id: "root", name: "Unfiled" }, ...folders.data.folders].map((f) => (
            <button
              key={f.id || "all"}
              onClick={() => (setFolderId(f.id), setPage(1))}
              aria-pressed={folderId === f.id}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition",
                folderId === f.id ? "border-primary/50 bg-primary/10 text-primary" : "border-border text-foreground-muted hover:text-foreground"
              )}
            >
              <Folder className="h-3 w-3" /> {f.name}
              {"fileCount" in f && <span className="text-foreground-subtle">{(f as { fileCount: number }).fileCount}</span>}
            </button>
          ))}
        </div>
      )}

      {uploads.length > 0 && (
        <Card className="divide-y divide-border">
          {uploads.map((u) => (
            <div key={u.name} className="flex items-center gap-3 px-3 py-2 text-xs">
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              {u.error ? (
                <span className="text-danger">{u.error}</span>
              ) : (
                <div className="h-1.5 w-32 overflow-hidden rounded bg-surface-elevated" role="progressbar" aria-valuenow={u.progress} aria-valuemin={0} aria-valuemax={100}>
                  <div className="h-full bg-primary transition-all" style={{ width: `${u.progress}%` }} />
                </div>
              )}
              {u.error && (
                <button className="text-foreground-subtle hover:text-foreground" onClick={() => setUploads((all) => all.filter((x) => x.name !== u.name))}>
                  Dismiss
                </button>
              )}
            </div>
          ))}
        </Card>
      )}

      {files.isError ? (
        <Alert tone="danger" title="Could not load files">
          {errorMessage(files.error)}
        </Alert>
      ) : files.isLoading ? (
        <Skeleton className="h-40" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={debouncedSearch ? "No matching files" : "No files yet"}
          description={projectId ? "Upload specifications, diagrams or reports. Files are stored privately and shared through expiring links." : "Files uploaded to any project in this workspace appear here."}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="border-b border-border bg-surface-elevated/50 text-xs text-foreground-subtle">
                <tr>
                  <th className="px-3 py-2 font-medium">Name</th>
                  {!projectId && <th className="px-3 py-2 font-medium">Project</th>}
                  <th className="px-3 py-2 font-medium">Size</th>
                  <th className="px-3 py-2 font-medium">Uploaded</th>
                  <th className="px-3 py-2 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((file) => {
                  const isImage = file.mimeType.startsWith("image/");
                  const ownerId = typeof file.owner === "object" ? file.owner._id : file.owner;
                  return (
                    <tr key={file.id} className="hover:bg-surface-elevated/40">
                      <td className="px-3 py-2">
                        <span className="flex min-w-0 items-center gap-2">
                          {isImage ? <ImageIcon className="h-4 w-4 shrink-0 text-secondary" /> : <FileText className="h-4 w-4 shrink-0 text-foreground-subtle" />}
                          <span className="truncate text-foreground">{file.filename}</span>
                          <Badge className="hidden uppercase sm:inline-flex">{file.format || file.filename.split(".").pop()}</Badge>
                        </span>
                      </td>
                      {!projectId && <td className="px-3 py-2 text-foreground-muted">{nameOf(file.projectId)}</td>}
                      <td className="px-3 py-2 tabular-nums text-foreground-muted">{formatBytes(file.size)}</td>
                      <td className="px-3 py-2 text-xs text-foreground-muted">
                        {formatDateTime(file.createdAt)}
                        {nameOf(file.owner) && <span className="block text-foreground-subtle">{nameOf(file.owner)}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="icon" aria-label={`Download ${file.filename}`} title="Download (link expires in 5 minutes)" onClick={() => download(file)} disabled={!configured}>
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {canWrite && (isWorkspaceAdmin || ownerId === user?.id) && (
                            <Button variant="ghost" size="icon" aria-label={`Delete ${file.filename}`} title="Delete" onClick={() => setPendingDelete(file)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Pager pagination={files.data?.pagination} onPage={setPage} />

      <ConfirmDialog
        open={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => pendingDelete && deleteMutation.mutate(pendingDelete)}
        loading={deleteMutation.isPending}
        title="Delete file?"
        description={
          <>
            <span className="text-foreground">{pendingDelete?.filename}</span> will be permanently removed from storage. This cannot be undone.
          </>
        }
        confirmLabel="Delete file"
      />

      <Dialog
        open={folderDialog}
        onClose={() => setFolderDialog(false)}
        title="New folder"
        size="sm"
        footer={
          <>
            <Button onClick={() => setFolderDialog(false)}>Cancel</Button>
            <Button variant="primary" type="submit" form="folder-form" loading={folderMutation.isPending} disabled={!folderName.trim()}>
              Create
            </Button>
          </>
        }
      >
        <form
          id="folder-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (folderName.trim()) folderMutation.mutate();
          }}
        >
          <Input aria-label="Folder name" data-autofocus maxLength={80} value={folderName} onChange={(e) => setFolderName(e.target.value)} placeholder="e.g. Designs" />
        </form>
      </Dialog>
    </div>
  );
}
