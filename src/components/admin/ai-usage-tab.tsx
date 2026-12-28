"use client";

import React from "react";
import { errorMessage } from "@/lib/api/client";
import { useAdminAiUsage } from "@/hooks/use-admin";
import { BarList } from "@/components/charts/bar-list";
import { LineChart } from "@/components/charts/line-chart";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Card, StatCard } from "@/components/ui/layout";
import { ChartCard } from "@/components/admin/admin-shared";

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Groq usage across every user (each user's own keys): volume, failures, purposes, models, heaviest users. */
export function AiUsageTab({ days, onOpenUser }: { days: number; onOpenUser: (id: string) => void }) {
  const { data, isLoading, error } = useAdminAiUsage(days);
  if (error) return <Alert tone="danger">{errorMessage(error)}</Alert>;
  if (isLoading || !data) return <Skeleton className="h-96" />;
  const failRate = data.totals.calls ? Math.round((data.totals.failures / data.totals.calls) * 100) : 0;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="AI calls" value={data.totals.calls.toLocaleString()} />
        <StatCard label="Tokens" value={compact.format(data.totals.tokens)} />
        <StatCard label="Failures" value={<span className={failRate > 10 ? "text-danger" : undefined}>{data.totals.failures}</span>} hint={`${failRate}% of calls`} />
        <StatCard label="Avg latency" value={`${data.totals.avgLatencyMs.toLocaleString()} ms`} hint="Successful calls" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Calls and failures" subtitle="Per day">
          <LineChart
            aria-label="AI calls and failures per day"
            series={[
              { key: "calls", label: "Calls", points: data.series.calls },
              { key: "failures", label: "Failures", points: data.series.failures },
            ]}
            height={200}
          />
        </ChartCard>
        <ChartCard title="Tokens" subtitle="Per day">
          <LineChart aria-label="Tokens per day" series={[{ key: "tokens", label: "Tokens", points: data.series.tokens }]} height={200} valueLabel={(v) => compact.format(v)} />
        </ChartCard>
        <ChartCard title="By purpose">
          <BarList items={data.byPurpose} />
        </ChartCard>
        <ChartCard title="By outcome">
          <BarList items={data.byOutcome} />
        </ChartCard>
        <ChartCard title="By model">
          <BarList items={data.byModel} />
        </ChartCard>
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold">Heaviest users</h3>
          <ul className="divide-y divide-border text-sm">
            {data.topUsers.length === 0 && <li className="py-4 text-center text-xs text-foreground-subtle">No usage yet.</li>}
            {data.topUsers.map((u) => (
              <li key={u.id}>
                <button type="button" onClick={() => onOpenUser(u.id)} className="flex w-full items-center gap-2 py-1.5 text-left hover:text-primary">
                  <span className="min-w-0 flex-1 truncate">
                    {u.name} <span className="text-xs text-foreground-subtle">{u.email}</span>
                  </span>
                  <span className="text-xs tabular-nums text-foreground-muted">{u.calls} calls</span>
                  <span className="w-16 text-right text-xs tabular-nums">{compact.format(u.tokens)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
