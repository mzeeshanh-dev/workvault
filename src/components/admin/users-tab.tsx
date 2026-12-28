"use client";

import React, { useState } from "react";
import { Search } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { formatDateTime } from "@/lib/utils";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useAdminUsers } from "@/hooks/use-admin";
import { Input, Select } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Card, Pager } from "@/components/ui/layout";

/** Every account with usage counts; click a row for details and actions. */
export function UsersTab({ onOpenUser }: { onOpenUser: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebouncedValue(search.trim(), 300);
  const users = useAdminUsers({ search: q || undefined, status: status || undefined, role: role || undefined, page });
  const reset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-[1fr_160px_160px]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-foreground-subtle" />
          <Input value={search} onChange={(e) => reset(setSearch)(e.target.value)} placeholder="Search name or email…" className="pl-8" aria-label="Search users" />
        </div>
        <Select value={status} onChange={(e) => reset(setStatus)(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </Select>
        <Select value={role} onChange={(e) => reset(setRole)(e.target.value)} aria-label="Role">
          <option value="">Any role</option>
          <option value="SUPER_ADMIN">Super Admin</option>
          <option value="USER">User</option>
        </Select>
      </div>
      {users.isError && <Alert tone="danger">{errorMessage(users.error)}</Alert>}
      {users.isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="admin-users">
            <thead className="border-b border-border text-xs text-foreground-subtle">
              <tr>
                <th className="px-3 py-2 font-medium">User</th>
                <th className="px-3 py-2 font-medium">Role</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 text-right font-medium">Projects</th>
                <th className="px-3 py-2 text-right font-medium">Entries</th>
                <th className="px-3 py-2 font-medium">Last sign-in</th>
                <th className="px-3 py-2 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.data?.data.map((u) => (
                <tr key={u.id} onClick={() => onOpenUser(u.id)} className="cursor-pointer hover:bg-surface-elevated/60">
                  <td className="px-3 py-2">
                    <button type="button" className="text-left hover:text-primary" onClick={() => onOpenUser(u.id)}>
                      <span className="block font-medium">{u.name}</span>
                      <span className="block text-xs text-foreground-subtle">{u.email}</span>
                    </button>
                  </td>
                  <td className="px-3 py-2">{u.systemRole === "SUPER_ADMIN" ? <Badge tone="primary">Super Admin</Badge> : <span className="text-xs text-foreground-muted">User</span>}</td>
                  <td className="px-3 py-2">
                    <Badge tone={u.status === "active" ? "success" : "danger"}>{u.status}</Badge>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.projects}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.entries}</td>
                  <td className="px-3 py-2 text-xs text-foreground-muted">{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"}</td>
                  <td className="px-3 py-2 text-xs text-foreground-muted">{formatDateTime(u.createdAt)}</td>
                </tr>
              ))}
              {users.data?.data.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-xs text-foreground-subtle">
                    No users match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      )}
      <Pager pagination={users.data?.pagination} onPage={setPage} />
    </div>
  );
}
