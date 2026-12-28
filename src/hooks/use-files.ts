"use client";

import { useCallback, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DeletionResult, FileItem } from "@/lib/api/types";

export interface StorageStatus {
  configured: boolean;
  maxBytes: number;
  acceptedExtensions: string[];
}

interface UploadIntent {
  fileId: string;
  upload: { url: string; fields: Record<string, string> };
}

export interface FileFilters {
  projectId?: string;
  search?: string;
  ingestion?: string;
  page?: number;
}

export type UploadStage = "hashing" | "uploading" | "verifying" | "processing" | "done" | "error";

export interface UploadProgress {
  key: string;
  name: string;
  stage: UploadStage;
  progress: number;
  message?: string;
}

/** Any file change refreshes the library, the dashboard and project statistics. */
function useInvalidateFiles() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.files.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
  };
}

export function useStorageStatus() {
  return useQuery({ queryKey: queryKeys.files.status, queryFn: () => api<StorageStatus>("/api/v1/files/status"), staleTime: 5 * 60_000 });
}

export function useFiles(filters: FileFilters) {
  return useQuery({
    queryKey: queryKeys.files.list({ ...filters }),
    queryFn: () => apiPage<FileItem>(`/api/v1/files${qs({ ...filters, limit: 20 })}`),
    placeholderData: keepPreviousData,
    // Keep polling while something is still being processed or deleted.
    refetchInterval: (query) =>
      query.state.data?.data.some((f) => f.ingestion.status === "queued" || f.ingestion.status === "processing") ? 5000 : false,
  });
}

export function useDeleteFile() {
  const invalidate = useInvalidateFiles();
  return useMutation({
    mutationFn: (id: string) => api<DeletionResult>(`/api/v1/files/${id}`, { method: "DELETE" }),
    onSettled: () => invalidate(),
  });
}

export function useRetryDeletion() {
  const invalidate = useInvalidateFiles();
  return useMutation({
    mutationFn: (id: string) => api<DeletionResult>(`/api/v1/files/${id}/deletion`, { method: "POST" }),
    onSettled: () => invalidate(),
  });
}

export function useRetryIngestion() {
  const invalidate = useInvalidateFiles();
  return useMutation({
    mutationFn: (id: string) => api<{ outcome: { status: string; message?: string }; file: FileItem }>(`/api/v1/files/${id}/ingest`, { method: "POST", body: { retry: true } }),
    onSettled: () => invalidate(),
  });
}

async function sha256(file: File): Promise<string | undefined> {
  // Hashing very large files in the browser is slow; the server computes the authoritative hash anyway.
  if (!globalThis.crypto?.subtle || file.size > 50 * 1024 * 1024) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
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

/**
 * Upload pipeline for one project: checksum → signed intent → direct upload → server
 * verification → text/knowledge extraction. Each file reports its stage for the UI; an
 * extraction failure leaves the file stored and retryable rather than failing the upload.
 */
export function useFileUpload(projectId: string | undefined) {
  const invalidate = useInvalidateFiles();
  const [uploads, setUploads] = useState<UploadProgress[]>([]);

  const update = (key: string, patch: Partial<UploadProgress>) => setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));
  const dismiss = useCallback((key: string) => setUploads((list) => list.filter((u) => u.key !== key)), []);

  const uploadOne = async (file: File) => {
    if (!projectId) return;
    const key = `${file.name}-${file.size}-${Date.now()}`;
    setUploads((list) => [...list, { key, name: file.name, stage: "hashing", progress: 0 }]);
    try {
      const checksum = await sha256(file);
      const intent = await api<UploadIntent>(`/api/v1/projects/${projectId}/files`, { method: "POST", body: { filename: file.name, size: file.size, checksum } });
      update(key, { stage: "uploading" });
      const result = await uploadDirect(intent, file, (progress) => update(key, { progress }));
      update(key, { stage: "verifying", progress: 100 });
      await api(`/api/v1/files/${intent.fileId}/finalize`, { method: "POST", body: { publicId: result.public_id, version: result.version, signature: result.signature } });
      invalidate();
      update(key, { stage: "processing" });
      const { outcome } = await api<{ outcome: { status: string; message?: string } }>(`/api/v1/files/${intent.fileId}/ingest`, { method: "POST", body: {} });
      const message =
        outcome.status === "completed"
          ? "Text and knowledge extracted"
          : outcome.status === "no_text"
            ? "Stored — no machine-readable text (scanned?)"
            : outcome.status === "duplicate"
              ? "Stored — identical file already in project"
              : outcome.status === "not_applicable"
                ? "Stored (images are not indexed)"
                : outcome.status === "failed"
                  ? `Stored, but processing failed: ${outcome.message ?? "retry from the list"}`
                  : "Stored — processing continues in the background";
      update(key, { stage: outcome.status === "failed" ? "error" : "done", message });
    } catch (err) {
      update(key, { stage: "error", message: errorMessage(err) });
    } finally {
      invalidate();
    }
  };

  const upload = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) await uploadOne(file);
  };

  return { uploads, upload, dismiss };
}
