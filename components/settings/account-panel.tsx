"use client";

import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, LogOut } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { SessionInfo } from "@/lib/api/types";
import { formatDateTime } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Card, SectionTitle } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

const ROLE_LABEL = { WORKSPACE_OWNER: "Owner", WORKSPACE_ADMIN: "Admin", MEMBER: "Member", VIEWER: "Viewer" } as const;

function describeAgent(ua?: string): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

export function AccountPanel() {
  const { user, workspace } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const sessions = useQuery({ queryKey: queryKeys.sessions, queryFn: () => api<SessionInfo[]>("/api/v1/auth/sessions") });

  const revoke = useMutation({
    mutationFn: (id?: string) => (id ? api(`/api/v1/auth/sessions/${id}`, { method: "DELETE" }) : api("/api/v1/auth/sessions", { method: "DELETE" })),
    onSuccess: (_d, id) => {
      toast.success(id ? "Session signed out" : "All other sessions signed out");
      queryClient.invalidateQueries({ queryKey: queryKeys.sessions });
    },
    onError: (err) => toast.error("Could not revoke session", errorMessage(err)),
  });

  const others = sessions.data?.filter((s) => !s.current) ?? [];

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <SectionTitle title="Profile" />
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-xs text-foreground-subtle">Name</dt>
            <dd className="mt-0.5 text-foreground">{user?.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-foreground-subtle">Email</dt>
            <dd className="mt-0.5 break-all text-foreground">{user?.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-foreground-subtle">Active workspace</dt>
            <dd className="mt-0.5 flex items-center gap-2 text-foreground">
              {workspace?.name} {workspace && <Badge>{ROLE_LABEL[workspace.role]}</Badge>}
            </dd>
          </div>
        </dl>
      </Card>

      <Card className="p-5">
        <SectionTitle
          title="Active sessions"
          action={
            others.length > 0 && (
              <Button size="sm" variant="danger" onClick={() => revoke.mutate(undefined)} loading={revoke.isPending && revoke.variables === undefined}>
                <LogOut className="h-3.5 w-3.5" /> Sign out other sessions
              </Button>
            )
          }
        />
        <p className="mt-1 text-xs text-foreground-muted">Each sign-in creates a session that stays valid for up to 30 days of inactivity. Revoking one signs that device out immediately.</p>
        <div className="mt-4">
          {sessions.isError ? (
            <Alert tone="danger">{errorMessage(sessions.error)}</Alert>
          ) : sessions.isLoading ? (
            <Skeleton className="h-24" />
          ) : (
            <ul className="divide-y divide-border rounded-md border border-border">
              {sessions.data?.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <Laptop className="h-4 w-4 shrink-0 text-foreground-subtle" />
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 truncate text-sm text-foreground">
                        {describeAgent(s.userAgent)} {s.current && <Badge tone="success">This device</Badge>}
                      </p>
                      <p className="text-[11px] text-foreground-subtle">
                        {s.ipAddress ?? "Unknown IP"} · last active {formatDateTime(s.lastUsedAt)} · signed in {formatDateTime(s.createdAt)}
                      </p>
                    </div>
                  </div>
                  {!s.current && (
                    <Button size="sm" variant="ghost" onClick={() => revoke.mutate(s.id)} loading={revoke.isPending && revoke.variables === s.id}>
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
