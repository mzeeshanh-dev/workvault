"use client";

import React from "react";
import { Activity, AlertTriangle, Bot, Eye, FileText, HardDrive, UserPlus, Users } from "lucide-react";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { useAdminOverview } from "@/hooks/use-admin";
import { LineChart } from "@/components/charts/line-chart";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Card, StatCard } from "@/components/ui/layout";
import { errorMessage } from "@/lib/api/client";
import { ChartCard } from "@/components/admin/admin-shared";

export function OverviewTab({ days, onOpenUser }: { days: number; onOpenUser: (id: string) => void }) {
  const { data, isLoading, error } = useAdminOverview(days);
  if (error) return <Alert tone="danger">{errorMessage(error)}</Alert>;
  if (isLoading || !data) return <Skeleton className="h-96" />;
  const t = data.totals;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Users" value={t.users.toLocaleString()} hint={`${t.suspended} suspended · ${t.superAdmins} admin`} icon={Users} />
        <StatCard label="Active (7 days)" value={t.active7.toLocaleString()} hint={`${t.active30} in 30 days`} icon={Activity} />
        <StatCard label="Sign-ups (30 days)" value={t.signups30.toLocaleString()} hint={`${t.signups7} this week`} icon={UserPlus} />
        <StatCard label="Progress entries" value={t.entries.toLocaleString()} hint={`${t.projects} projects · ${t.notes} notes`} icon={FileText} />
        <StatCard label={`Page views (${data.days}d)`} value={t.pageViews.toLocaleString()} hint={`${t.visitors} visits`} icon={Eye} />
        <StatCard label={`AI calls (${data.days}d)`} value={t.aiCalls.toLocaleString()} hint={`${t.aiTokens.toLocaleString()} tokens · ${t.aiFailures} failed`} icon={Bot} />
        <StatCard label="Storage" value={formatBytes(t.storageBytes, 1)} hint={`${t.files} files · ${t.groqKeys} Groq keys`} icon={HardDrive} />
        <StatCard
          label="Errors (24h)"
          value={<span className={t.errors24h ? "text-danger" : undefined}>{t.errors24h}</span>}
          hint={t.errors24h ? "See Logs" : "All clear"}
          icon={AlertTriangle}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Sign-ups" subtitle="New accounts per day">
          <LineChart aria-label="Sign-ups per day" series={[{ key: "signups", label: "Sign-ups", points: data.series.signups }]} height={180} />
        </ChartCard>
        <ChartCard title="Progress entries" subtitle="Entries recorded per day, all users">
          <LineChart aria-label="Progress entries per day" series={[{ key: "entries", label: "Entries", points: data.series.entries }]} height={180} />
        </ChartCard>
        <ChartCard title="Traffic" subtitle="App page views per day">
          <LineChart aria-label="Page views per day" series={[{ key: "views", label: "Page views", points: data.series.pageViews }]} height={180} />
        </ChartCard>
        <ChartCard title="AI calls" subtitle="Groq requests per day, all users">
          <LineChart aria-label="AI calls per day" series={[{ key: "ai", label: "AI calls", points: data.series.aiCalls }]} height={180} />
        </ChartCard>
      </div>

      <Card className="p-4">
        <h3 className="mb-2 text-sm font-semibold">Newest accounts</h3>
        <ul className="divide-y divide-border">
          {data.recentSignups.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => onOpenUser(u.id)} className="flex w-full items-center gap-3 py-2 text-left text-sm hover:text-primary">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{u.name.slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{u.name}</span>
                  <span className="block truncate text-xs text-foreground-subtle">{u.email}</span>
                </span>
                {u.systemRole === "SUPER_ADMIN" && <Badge tone="primary">Admin</Badge>}
                {u.status === "suspended" && <Badge tone="danger">Suspended</Badge>}
                <span className="text-xs text-foreground-subtle">{formatDateTime(u.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
