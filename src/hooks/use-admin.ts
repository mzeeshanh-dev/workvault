"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiPage, apiRaw, qs, type Pagination } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { AdminActivityEvent, AdminAiUsage, AdminLogEntry, AdminOverview, AdminTraffic, AdminUser, AdminUserDetail } from "@/lib/api/types";

/** Super Admin data hooks. Every endpoint is rejected server-side for non-admins. */
export function useAdminOverview(days: number) {
  return useQuery({ queryKey: queryKeys.admin.overview(days), queryFn: () => api<AdminOverview>(`/api/v1/admin/overview${qs({ days })}`), placeholderData: keepPreviousData, refetchInterval: 60_000 });
}

export function useAdminTraffic(days: number) {
  return useQuery({ queryKey: queryKeys.admin.traffic(days), queryFn: () => api<AdminTraffic>(`/api/v1/admin/traffic${qs({ days })}`), placeholderData: keepPreviousData });
}

export function useAdminAiUsage(days: number) {
  return useQuery({ queryKey: queryKeys.admin.aiUsage(days), queryFn: () => api<AdminAiUsage>(`/api/v1/admin/ai-usage${qs({ days })}`), placeholderData: keepPreviousData });
}

export function useAdminUsers(params: { search?: string; status?: string; role?: string; page: number }) {
  return useQuery({
    queryKey: queryKeys.admin.users(params),
    queryFn: () => apiPage<AdminUser>(`/api/v1/admin/users${qs(params)}`),
    placeholderData: keepPreviousData,
  });
}

export function useAdminUser(id: string | null) {
  return useQuery({ queryKey: queryKeys.admin.user(id ?? ""), queryFn: () => api<AdminUserDetail>(`/api/v1/admin/users/${id}`), enabled: !!id });
}

export function useAdminActivity(params: { action?: string; userId?: string; q?: string; page: number }) {
  return useQuery({
    queryKey: queryKeys.admin.activity(params),
    queryFn: () => apiRaw<{ data: AdminActivityEvent[]; actions: string[]; pagination: Pagination }>(`/api/v1/admin/activity${qs(params)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}

export function useAdminLogs(params: { level?: string; q?: string; page: number }) {
  return useQuery({
    queryKey: queryKeys.admin.logs(params),
    queryFn: () => apiRaw<{ data: AdminLogEntry[]; summary: { errors24h: number; warnings24h: number }; pagination: Pagination }>(`/api/v1/admin/logs${qs(params)}`),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });
}

export function useAdminUserActions() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.all });
  return {
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; status?: "active" | "suspended"; systemRole?: "SUPER_ADMIN" | "USER" }) =>
        api<{ revokedSessions?: number }>(`/api/v1/admin/users/${id}`, { method: "PATCH", body }),
      onSuccess: invalidate,
    }),
    revokeSessions: useMutation({
      mutationFn: (id: string) => api<{ revokedSessions: number }>(`/api/v1/admin/users/${id}/sessions`, { method: "DELETE" }),
      onSuccess: invalidate,
    }),
  };
}

export function useAdminAssistant() {
  return useMutation({
    mutationFn: (input: { question: string; history: Array<{ role: "user" | "assistant"; content: string }> }) =>
      api<{ answer: string; toolsUsed: string[] }>("/api/v1/admin/assistant", { method: "POST", body: input }),
  });
}
