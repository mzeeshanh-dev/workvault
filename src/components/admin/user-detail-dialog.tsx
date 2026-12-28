"use client";

import React, { useState } from "react";
import { KeyRound, LogOut, Shield, ShieldOff, UserCheck, UserX } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useAdminUser, useAdminUserActions } from "@/hooks/use-admin";
import { LineChart } from "@/components/charts/line-chart";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import { actionLabel, actionTone } from "@/components/admin/admin-shared";

type Action = "suspend" | "reactivate" | "promote" | "demote" | "signout";

function Metric({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-foreground-subtle">{label}</div>
      <div className="text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/** One account: profile, usage, sessions, activity, and the admin actions. Shows metadata only. */
export function UserDetailDialog({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const { data, isLoading, error } = useAdminUser(userId);
  const { update, revokeSessions } = useAdminUserActions();
  const [confirm, setConfirm] = useState<Action | null>(null);
  const isSelf = !!data && me?.id === data.user.id;

  const run = async (action: Action) => {
    if (!data) return;
    try {
      if (action === "signout") {
        const r = await revokeSessions.mutateAsync(data.user.id);
        toast.success("Signed out everywhere", `${r.revokedSessions} session(s) ended`);
      } else {
        const body = action === "suspend" ? { status: "suspended" as const } : action === "reactivate" ? { status: "active" as const } : { systemRole: action === "promote" ? ("SUPER_ADMIN" as const) : ("USER" as const) };
        await update.mutateAsync({ id: data.user.id, ...body });
        toast.success({ suspend: "Account suspended", reactivate: "Account reactivated", promote: "Now a Super Admin", demote: "Super Admin removed" }[action], data.user.email);
      }
    } catch (err) {
      toast.error("Action failed", errorMessage(err));
    } finally {
      setConfirm(null);
    }
  };

  const confirmCopy: Record<Action, { title: string; body: string; label: string }> = {
    suspend: { title: "Suspend this account?", body: "They are signed out everywhere and cannot sign in until reactivated. Their data is kept.", label: "Suspend" },
    reactivate: { title: "Reactivate this account?", body: "They can sign in again.", label: "Reactivate" },
    promote: { title: "Make Super Admin?", body: "They get full access to this admin panel (platform metadata, user management). They still cannot read other users' content.", label: "Make Super Admin" },
    demote: { title: "Remove Super Admin?", body: "They lose admin access and are signed out everywhere.", label: "Remove admin" },
    signout: { title: "Sign out everywhere?", body: "Every active session of this user ends; they must sign in again.", label: "Sign out" },
  };

  return (
    <Dialog open={!!userId} onClose={onClose} title={data ? data.user.name : "User"} description={data?.user.email} size="xl">
      {error && <Alert tone="danger">{errorMessage(error)}</Alert>}
      {isLoading || !data ? (
        <Skeleton className="h-80" />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={data.user.status === "active" ? "success" : "danger"}>{data.user.status}</Badge>
            {data.user.systemRole === "SUPER_ADMIN" && <Badge tone="primary">Super Admin</Badge>}
            {data.user.lockedUntil && <Badge tone="warning">Locked until {formatDateTime(data.user.lockedUntil)}</Badge>}
            <span className="text-xs text-foreground-subtle">
              Joined {formatDateTime(data.user.createdAt)} · last sign-in {data.user.lastLoginAt ? formatDateTime(data.user.lastLoginAt) : "never"} · {data.user.timezone}
            </span>
          </div>

          {!isSelf && (
            <div className="flex flex-wrap gap-2">
              {data.user.status === "active" ? (
                <Button variant="danger" onClick={() => setConfirm("suspend")} disabled={data.user.systemRole === "SUPER_ADMIN"} title={data.user.systemRole === "SUPER_ADMIN" ? "Remove Super Admin first" : undefined}>
                  <UserX className="h-3.5 w-3.5" /> Suspend
                </Button>
              ) : (
                <Button onClick={() => setConfirm("reactivate")}>
                  <UserCheck className="h-3.5 w-3.5" /> Reactivate
                </Button>
              )}
              {data.user.systemRole === "SUPER_ADMIN" ? (
                <Button onClick={() => setConfirm("demote")}>
                  <ShieldOff className="h-3.5 w-3.5" /> Remove Super Admin
                </Button>
              ) : (
                <Button onClick={() => setConfirm("promote")} disabled={data.user.status !== "active"}>
                  <Shield className="h-3.5 w-3.5" /> Make Super Admin
                </Button>
              )}
              <Button onClick={() => setConfirm("signout")} disabled={data.sessions.length === 0}>
                <LogOut className="h-3.5 w-3.5" /> Sign out everywhere
              </Button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            <Metric label="Projects" value={data.counts.projects} />
            <Metric label="Entries" value={data.counts.entries} />
            <Metric label="Notes" value={data.counts.notes} />
            <Metric label="Files" value={data.counts.files} />
            <Metric label="Storage" value={formatBytes(data.counts.storageBytes, 1)} />
            <Metric label="AI calls 30d" value={data.ai30d.calls} />
            <Metric label="AI failures" value={data.ai30d.failures} />
          </div>

          <div>
            <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Entries per day (30 days)</h4>
            <LineChart aria-label="Entries per day" series={[{ key: "entries", label: "Entries", points: data.entrySeries }]} height={150} />
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Workspaces</h4>
              <ul className="space-y-1 text-sm">
                {data.workspaces.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{w.name}</span>
                    <span className="text-xs text-foreground-muted">{w.role.replace("WORKSPACE_", "").toLowerCase()}</span>
                  </li>
                ))}
              </ul>
              <h4 className="mb-2 mt-4 flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">
                <KeyRound className="h-3 w-3" /> Groq keys
              </h4>
              {data.groqKeys.length === 0 ? (
                <p className="text-xs text-foreground-subtle">No keys — AI features are unavailable to this user.</p>
              ) : (
                <ul className="space-y-1 text-xs">
                  {data.groqKeys.map((k, i) => (
                    <li key={i} className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{k.label}</span>
                      <Badge tone={k.isActive && k.isValid ? "success" : "danger"}>{k.status.toLowerCase().replace(/_/g, " ")}</Badge>
                      <span className="text-foreground-subtle">{k.model}</span>
                    </li>
                  ))}
                </ul>
              )}
              <h4 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Active sessions ({data.sessions.length})</h4>
              <ul className="space-y-1 text-xs text-foreground-muted">
                {data.sessions.map((s) => (
                  <li key={s.id} className="truncate" title={s.userAgent ?? undefined}>
                    {s.ipAddress ?? "unknown IP"} · last used {formatDateTime(s.lastUsedAt)}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Recent activity</h4>
              <ul className="chat-scroll max-h-72 space-y-1.5 overflow-y-auto pr-1">
                {data.activity.length === 0 && <li className="text-xs text-foreground-subtle">No activity recorded.</li>}
                {data.activity.map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-xs">
                    <Badge tone={actionTone(a.action)}>{actionLabel(a.action)}</Badge>
                    <span className="truncate text-foreground-muted">{Object.entries(a.metadata).map(([k, v]) => `${k}: ${v}`).join(" · ")}</span>
                    <span className="ml-auto shrink-0 text-foreground-subtle">{formatDateTime(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <p className="text-[11px] text-foreground-subtle">Admins see account metadata and counts only. Progress notes, documents and API keys stay private to each user.</p>
        </div>
      )}
      {confirm && (
        <ConfirmDialog
          open
          onClose={() => setConfirm(null)}
          onConfirm={() => run(confirm)}
          title={confirmCopy[confirm].title}
          description={confirmCopy[confirm].body}
          confirmLabel={confirmCopy[confirm].label}
          tone={confirm === "reactivate" || confirm === "promote" ? "primary" : "danger"}
          loading={update.isPending || revokeSessions.isPending}
        />
      )}
    </Dialog>
  );
}
