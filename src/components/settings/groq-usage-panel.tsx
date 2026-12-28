"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Gauge, KeyRound, Pencil, RefreshCw, ShieldCheck, Timer } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DimensionUsage, Limits, UsageKey, UsageOverview } from "@/lib/api/types";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import { Dialog } from "@/components/ui/dialog";
import { Card, SectionTitle } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { STATE_META } from "@/components/settings/groq-credentials-panel";

const n = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const ORDER: Array<{ key: keyof Limits; short: string; label: string }> = [
  { key: "requestsPerMinute", short: "RPM", label: "Requests per minute" },
  { key: "requestsPerDay", short: "RPD", label: "Requests per day" },
  { key: "tokensPerMinute", short: "TPM", label: "Tokens per minute" },
  { key: "tokensPerDay", short: "TPD", label: "Tokens per day" },
];

function fmt(v: number) {
  return v >= 100_000 ? compact.format(v) : n.format(v);
}

function Bar({ d, short, label, cutoff }: { d?: DimensionUsage; short: string; label: string; cutoff: number }) {
  if (!d) return null;
  const cutoffLimit = Math.floor(d.limit * (cutoff / 100));
  const pct = Math.min(100, (d.used / Math.max(1, cutoffLimit)) * 100);
  const color = d.ratio >= cutoff / 100 ? "bg-danger" : d.ratio >= 0.8 ? "bg-warning" : "bg-success";
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-semibold text-foreground" data-tip={label}>
          {short}
        </span>
        <span className="tabular-nums text-foreground-muted">
          <span className="font-semibold text-foreground">{fmt(d.remaining)}</span> left · {fmt(d.used)}/{fmt(cutoffLimit)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-elevated" role="meter" aria-label={label} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function LimitsDialog({ k, open, onClose }: { k: UsageKey; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [values, setValues] = useState<Record<keyof Limits, string>>(() =>
    Object.fromEntries(ORDER.map((o) => [o.key, k.limitsSource[o.key] === "configured" ? String(k.limits[o.key]) : ""])) as Record<keyof Limits, string>
  );
  const save = useMutation({
    mutationFn: () =>
      api(`/api/v1/groq/quota-groups/${k.quotaGroupId}`, {
        method: "PATCH",
        body: Object.fromEntries(ORDER.map((o) => [o.key, values[o.key].trim() ? Number(values[o.key]) : null])),
      }),
    onSuccess: () => {
      toast.success("Limits saved", k.label);
      queryClient.invalidateQueries({ queryKey: queryKeys.groq.all });
      onClose();
    },
    onError: (err) => toast.error("Could not save limits", errorMessage(err)),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Limits · ${k.label}`}
      description="Copy your plan's limits from console.groq.com/settings/limits. Empty fields use the model defaults shown."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending}>
            Save limits
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        {ORDER.map((o) => (
          <label key={o.key} className="space-y-1 text-xs">
            <span className="block text-foreground-muted">
              {o.short} · {o.label}
            </span>
            <Input
              inputMode="numeric"
              placeholder={`Default ${n.format(k.limits[o.key])}`}
              value={values[o.key]}
              onChange={(e) => setValues({ ...values, [o.key]: e.target.value.replace(/[^0-9]/g, "") })}
            />
          </label>
        ))}
      </div>
      {k.sharedWith > 0 && <p className="mt-3 text-xs text-warning">Shared by {k.sharedWith + 1} keys from the organization “{k.groupName}”.</p>}
    </Dialog>
  );
}

function KeyCard({ k, data }: { k: UsageKey; data: UsageOverview }) {
  const [editing, setEditing] = useState(false);
  const state = STATE_META[k.state];
  const local = (key: keyof Limits) => k.dimensions.find((d) => d.dimension === key && d.source === "estimated");
  const resetTime = new Date(data.dayResetsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  return (
    <Card className="flex flex-col gap-4 p-5" data-testid="usage-key">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-base font-semibold text-foreground">{k.label}</span>
            <Badge tone={state.tone}>{k.state === "ACTIVE" ? "Healthy" : state.label}</Badge>
          </div>
          <p className="mt-1 truncate font-mono text-xs text-foreground-subtle">
            {k.maskedKey} · {k.preferredModel} · #{k.index}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit limits for ${k.label}`} data-tip="Edit limits" data-tip-end="">
          <Pencil className="h-3.5 w-3.5" /> Limits
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {ORDER.map((o) => (
          <Bar key={o.key} d={local(o.key)} short={o.short} label={`${o.label} (${k.limitsSource[o.key] === "configured" ? "your limit" : "model default"})`} cutoff={data.cutoffPercent} />
        ))}
      </div>

      {k.resumeAt && <Alert tone="warning">Paused until {formatDateTime(k.resumeAt)}{k.statusReason ? ` — ${k.statusReason}` : ""}</Alert>}

      <p className="text-[11px] leading-relaxed text-foreground-subtle">
        Stops at {data.cutoffPercent}% of each limit · day resets {resetTime} ({data.timeZone}) · {n.format(k.requestsAllTime)} request{k.requestsAllTime === 1 ? "" : "s"} all-time
        {k.providerSnapshot &&
          ` · Groq reports RPD ${k.providerSnapshot.requestsPerDayLimit ? n.format(k.providerSnapshot.requestsPerDayLimit) : "—"}, TPM ${
            k.providerSnapshot.tokensPerMinuteLimit ? n.format(k.providerSnapshot.tokensPerMinuteLimit) : "—"
          }`}
        {k.sharedWith > 0 && ` · shares quota with ${k.sharedWith} other key${k.sharedWith > 1 ? "s" : ""}`}
      </p>
      <LimitsDialog k={k} open={editing} onClose={() => setEditing(false)} />
    </Card>
  );
}

function Tile({ icon: Icon, label, value, hint }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode; hint: string }) {
  return (
    <Card className="flex items-center gap-4 p-4">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-elevated text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-foreground-subtle">{label}</p>
        <p className="text-xl font-semibold tabular-nums text-foreground">{value}</p>
        <p className="truncate text-[11px] text-foreground-subtle">{hint}</p>
      </div>
    </Card>
  );
}

export function GroqUsagePanel() {
  // Polled only while this panel is mounted and the tab is visible.
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: queryKeys.groq.usage,
    queryFn: () => api<UsageOverview>("/api/v1/groq/metrics"),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });

  if (isError) return <Alert tone="danger">{errorMessage(error)}</Alert>;
  if (isLoading || !data) return <Skeleton className="h-96" />;

  const o = data.overview;
  const maxRequests = Math.max(1, ...data.history.map((h) => h.requests));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-foreground-muted">
          Keys rotate by headroom. A key is skipped once any limit reaches {data.cutoffPercent}% and the next key takes over. Counters reset daily at 12:00 AM ({data.timeZone}).
        </p>
        <Button onClick={() => refetch()} loading={isFetching} aria-label="Refresh usage">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile icon={ShieldCheck} label="Usable keys" value={`${o.healthy}/${o.configured}`} hint={`${o.nearLimit + o.cooldown} paused · ${o.invalid} invalid · ${o.disabled} disabled`} />
        <Tile icon={Activity} label="Requests left today" value={fmt(o.requestsLeftToday)} hint={`${n.format(data.today.requests)} used today`} />
        <Tile icon={Gauge} label="Tokens left today" value={fmt(o.tokensLeftToday)} hint={`${n.format(data.today.totalTokens)} used today`} />
        <Tile icon={Timer} label="Requests left this minute" value={fmt(o.requestsLeftThisMinute)} hint="across usable keys" />
      </div>

      {data.keys.length === 0 ? (
        <Card className="flex items-center gap-3 p-5 text-sm text-foreground-muted">
          <KeyRound className="h-4 w-4 text-primary" /> No keys yet — add one under “AI providers”.
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data.keys.map((k) => (
            <KeyCard key={k.id} k={k} data={data} />
          ))}
        </div>
      )}

      <Card className="p-5">
        <SectionTitle title="Requests per day (14 days)" />
        <div className="mt-4 flex h-24 items-end gap-1" role="img" aria-label="Requests per day over the last 14 days">
          {data.history.map((h) => (
            <div key={h.date} className="flex h-full flex-1 flex-col justify-end" data-tip={`${h.date}: ${h.requests} requests`}>
              <div className="rounded-t bg-primary/80" style={{ height: `${(h.requests / maxRequests) * 100}%`, minHeight: h.requests ? 2 : 0 }} />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-foreground-subtle">
          <span>{data.history[0]?.date}</span>
          <span>{data.history[data.history.length - 1]?.date}</span>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="p-5 pb-3">
          <SectionTitle title="Recent requests" />
        </div>
        {data.recentEvents.length === 0 ? (
          <p className="px-5 pb-5 text-xs text-foreground-muted">No requests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-y border-border bg-surface-elevated/50 text-foreground-subtle">
                <tr>
                  {["Time", "Purpose", "Key", "Model", "Tokens (in / out)", "Latency", "Result"].map((h) => (
                    <th key={h} className="px-3 py-2 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.recentEvents.map((e) => (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap px-3 py-2 text-foreground-muted">{formatDateTime(e.timestamp)}</td>
                    <td className="px-3 py-2 text-foreground">{e.purpose}</td>
                    <td className="px-3 py-2 text-foreground-muted">{e.credentialLabel}</td>
                    <td className="px-3 py-2 font-mono text-foreground-muted">{e.model}</td>
                    <td className="px-3 py-2 tabular-nums text-foreground-muted">
                      {n.format(e.promptTokens)} / {n.format(e.completionTokens)}
                    </td>
                    <td className="px-3 py-2 tabular-nums text-foreground-muted">{e.durationMs} ms</td>
                    <td className="px-3 py-2">
                      <Badge tone={e.outcome === "success" ? "success" : e.outcome === "rate_limited" ? "warning" : "danger"}>
                        {e.outcome}
                        {e.statusCode ? ` · ${e.statusCode}` : ""}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
