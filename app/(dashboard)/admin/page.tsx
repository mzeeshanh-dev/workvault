"use client";

import React, { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Shield } from "lucide-react";
import { apiPage, api, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { AdminUser } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, PageHeader, Pager } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

export default function AdminPage() {
  const { user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const debounced = useDebouncedValue(search.trim(), 300);
  const isAdmin = user?.systemRole === "SUPER_ADMIN";

  const users = useQuery({
    queryKey: queryKeys.admin.users({ debounced, page }),
    queryFn: () => apiPage<AdminUser>(`/api/v1/admin/users${qs({ search: debounced, page })}`),
    enabled: isAdmin,
    placeholderData: keepPreviousData,
  });

  const setStatus = useMutation({
    mutationFn: (u: AdminUser) =>
      api<{ revokedSessions: number }>(`/api/v1/admin/users/${u.id}`, { method: "PATCH", body: { status: u.status === "active" ? "suspended" : "active" } }),
    onSuccess: (res, u) => {
      toast.success(u.status === "active" ? `${u.name} suspended` : `${u.name} reactivated`, u.status === "active" ? `${res.revokedSessions} session(s) revoked` : undefined);
      setTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
    onError: (err) => toast.error("Action failed", errorMessage(err)),
  });

  if (!isAdmin) {
    return <Alert tone="danger" title="Not available">Platform administration requires the Super Admin role.</Alert>;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administration"
        description="Platform accounts. Super Admins manage account status only — workspace content is not visible here."
      />
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
        <Input aria-label="Search users" placeholder="Search name or email…" value={search} onChange={(e) => (setSearch(e.target.value), setPage(1))} className="pl-8" />
      </div>

      {users.isError ? (
        <Alert tone="danger">{errorMessage(users.error)}</Alert>
      ) : users.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b border-border bg-surface-elevated/50 text-xs text-foreground-subtle">
                <tr>
                  <th className="px-3 py-2 font-medium">User</th>
                  <th className="px-3 py-2 font-medium">Role</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Last login</th>
                  <th className="px-3 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.data?.data.map((u) => (
                  <tr key={u.id}>
                    <td className="px-3 py-2">
                      <p className="text-foreground">{u.name}</p>
                      <p className="text-xs text-foreground-subtle">{u.email}</p>
                    </td>
                    <td className="px-3 py-2">
                      {u.systemRole === "SUPER_ADMIN" ? (
                        <Badge tone="primary">
                          <Shield className="h-3 w-3" /> Super Admin
                        </Badge>
                      ) : (
                        <Badge>User</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={u.status === "active" ? "success" : "danger"} className="capitalize">
                        {u.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-xs text-foreground-muted">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"}</td>
                    <td className="px-3 py-2 text-right">
                      {u.systemRole !== "SUPER_ADMIN" && u.id !== user?.id && (
                        <Button size="sm" variant={u.status === "active" ? "danger" : "secondary"} onClick={() => setTarget(u)}>
                          {u.status === "active" ? "Suspend" : "Reactivate"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <Pager pagination={users.data?.pagination} onPage={setPage} />

      <ConfirmDialog
        open={!!target}
        onClose={() => setTarget(null)}
        onConfirm={() => target && setStatus.mutate(target)}
        loading={setStatus.isPending}
        tone={target?.status === "active" ? "danger" : "primary"}
        title={target?.status === "active" ? `Suspend ${target?.name}?` : `Reactivate ${target?.name}?`}
        description={
          target?.status === "active"
            ? "The account is signed out everywhere immediately and cannot sign in until reactivated. No data is deleted."
            : "The user will be able to sign in again."
        }
        confirmLabel={target?.status === "active" ? "Suspend" : "Reactivate"}
      />
    </div>
  );
}
