"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ProgressEntry, ProgressEntryVersion } from "@/lib/api/types";

export interface ProgressFilters {
  projectId?: string;
  from?: string;
  to?: string;
  q?: string;
  tag?: string;
  page?: number;
  limit?: number;
}

export interface CreateEntryInput {
  projectId: string;
  originalInput: string;
  workDate?: string;
  tags: string[];
  idempotencyKey: string;
  enrich: boolean;
  moduleName?: string;
  sameDay?: SameDayStrategy;
}

export type SameDayStrategy = "merge" | "replace" | "separate";

export interface SameDayOutcome {
  action: "merged" | "replaced" | "unchanged";
  added: number;
  duplicates: number;
}

export interface UpdateEntryInput {
  originalInput?: string;
  workDate?: string;
  tags?: string[];
  projectId?: string;
  moduleName?: string;
  expectedRevision: number;
}

/** Everything a change to an entry can affect: timelines, the entry, dashboard and project stats. */
function useInvalidateProgress() {
  const queryClient = useQueryClient();
  return (entryId?: string) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.progress.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
    queryClient.invalidateQueries({ queryKey: queryKeys.projects.all });
    if (entryId) queryClient.invalidateQueries({ queryKey: queryKeys.progress.detail(entryId) });
  };
}

export function useProgressEntries(filters: ProgressFilters) {
  return useQuery({
    queryKey: queryKeys.progress.list({ ...filters }),
    queryFn: () => apiPage<ProgressEntry>(`/api/v1/progress-entries${qs({ ...filters, limit: filters.limit ?? 20 })}`),
    placeholderData: keepPreviousData,
  });
}

export function useProgressEntry(id: string) {
  return useQuery({
    queryKey: queryKeys.progress.detail(id),
    queryFn: () => api<ProgressEntry>(`/api/v1/progress-entries/${id}`),
    enabled: !!id,
  });
}

export function useProgressVersions(id: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.progress.versions(id),
    queryFn: () => api<ProgressEntryVersion[]>(`/api/v1/progress-entries/${id}/versions`),
    enabled: enabled && !!id,
  });
}

/** The caller's existing entry for a project, module and day; a new note for that day merges into it. */
export function useSameDayEntry(projectId: string, workDate: string, moduleName: string) {
  return useQuery({
    queryKey: queryKeys.progress.sameDay(projectId, workDate, moduleName),
    queryFn: () => api<ProgressEntry | null>(`/api/v1/progress-entries/same-day${qs({ projectId, workDate, moduleName })}`),
    enabled: !!projectId && /^\d{4}-\d{2}-\d{2}$/.test(workDate),
    staleTime: 15_000,
  });
}

export function useCreateEntry() {
  const invalidate = useInvalidateProgress();
  return useMutation({
    mutationFn: (input: CreateEntryInput) =>
      api<{ entry: ProgressEntry; replayed: boolean; sameDay: SameDayOutcome | null }>("/api/v1/progress-entries", { method: "POST", body: input }),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateEntry(id: string) {
  const invalidate = useInvalidateProgress();
  return useMutation({
    mutationFn: (input: UpdateEntryInput) => api<ProgressEntry>(`/api/v1/progress-entries/${id}`, { method: "PATCH", body: input }),
    onSuccess: () => invalidate(id),
  });
}

export function useRetryEnrichment() {
  const invalidate = useInvalidateProgress();
  return useMutation({
    mutationFn: ({ id, force }: { id: string; force?: boolean }) =>
      api<{ outcome: { status: string; message?: string }; entry: ProgressEntry }>(`/api/v1/progress-entries/${id}/enrich`, { method: "POST", body: { force: !!force } }),
    onSuccess: (_data, vars) => invalidate(vars.id),
  });
}

export function useDeleteEntry() {
  const invalidate = useInvalidateProgress();
  return useMutation({
    mutationFn: (id: string) => api(`/api/v1/progress-entries/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidate(),
  });
}
