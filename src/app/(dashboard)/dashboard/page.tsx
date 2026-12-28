"use client";

import React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowRight, CalendarCheck, CalendarDays, CheckCircle2, FileText, FolderGit2, ListTodo, PenLine, Plus, Sparkles } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { useGreeting } from "@/hooks/use-greeting";
import { api, errorMessage } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { DashboardStats } from "@/lib/api/types";
import { Card, PageHeader, SectionTitle, StatCard } from "@/components/ui/layout";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { LineChart } from "@/components/charts/line-chart";
import { EntryComposer } from "@/components/progress/entry-composer";
import { FollowUpList } from "@/components/dashboard/follow-up-list";
import { EntryCard } from "@/components/progress/entry-card";
import { IngestionBadge } from "@/components/library/ingestion-badge";

const linkClass = "flex items-center gap-1 text-xs text-primary hover:underline";

export default function DashboardPage() {
  const { user, workspace, canWrite } = useAuth();
  const { data, isLoading, isError, error } = useQuery({ queryKey: queryKeys.dashboard, queryFn: () => api<DashboardStats>("/api/v1/dashboard") });
  const greeting = useGreeting(user?.timezone);
  const firstName = user?.name?.split(" ")[0] ?? "";

  return (
    <div className="space-y-8">
      <PageHeader
        title={
          <span data-testid="greeting">
            {greeting ? `${greeting.text}, ${firstName}` : `Welcome back, ${firstName}`} {greeting && <span aria-hidden="true">{greeting.emoji}</span>}
          </span>
        }
        description={
          <>
            {greeting && <span className="text-foreground">{greeting.time}</span>}
            {greeting && " · "}
            Workspace <span className="text-foreground">{workspace?.name}</span>
            {data ? ` · today is ${data.today} (${data.timeZone})` : ""}
          </>
        }
        actions={
          canWrite && (
            <Link href="/progress" className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover">
              <Plus className="h-3.5 w-3.5" /> Record today&apos;s work
            </Link>
          )
        }
      />

      {isError && (
        <Alert tone="danger" title="Could not load dashboard">
          {errorMessage(error)}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isLoading || !data ? (
          Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-[104px]" />)
        ) : (
          <>
            <StatCard label="Today" value={data.progress.today} icon={CalendarCheck} hint={`${data.progress.thisWeek} this week · ${data.progress.thisMonth} this month`} />
            <StatCard label="Progress entries" value={data.progress.total} icon={CalendarDays} hint={data.progress.pendingEnrichment ? `${data.progress.pendingEnrichment} awaiting AI` : "All structured"} />
            <StatCard label="Projects" value={data.projects.total} icon={FolderGit2} hint={`${data.projects.active} active · ${data.projects.archived} archived`} />
            <StatCard label="Documents processing" value={data.documents.pendingProcessing} icon={FileText} hint={`${data.ai.activeKeys} Groq key${data.ai.activeKeys === 1 ? "" : "s"} · ${data.ai.requests24h} AI calls (24h)`} />
          </>
        )}
      </div>

      {canWrite && (
        <section className="space-y-3">
          <SectionTitle icon={PenLine} title="Quick capture" action={<span className="text-[11px] text-foreground-subtle">Today is preselected · Ctrl+Enter saves</span>} />
          <EntryComposer />
        </section>
      )}

      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="min-w-0 space-y-3 p-4">
            <SectionTitle icon={Activity} title="Progress — last 30 days" />
            <LineChart
              aria-label="Entries and completed work items per day, last 30 days"
              series={[
                { key: "entries", label: "Entries", points: data.timeline.map((d) => ({ date: d.date, value: d.entries })) },
                { key: "done", label: "Items done", points: data.timeline.map((d) => ({ date: d.date, value: d.itemsDone })) },
              ]}
              height={200}
            />
          </Card>
          <Card className="min-w-0 space-y-3 p-4">
            <SectionTitle icon={FolderGit2} title="By project — entries per day" />
            {data.projectTimeline.length ? (
              <LineChart aria-label="Entries per day for your busiest projects" series={data.projectTimeline.map((p) => ({ key: p.projectId, label: p.name, points: p.points }))} height={200} />
            ) : (
              <p className="py-12 text-center text-xs text-foreground-subtle">No entries in the last 30 days.</p>
            )}
          </Card>
          <Card className="min-w-0 space-y-3 p-4 lg:col-span-2">
            <SectionTitle icon={Sparkles} title="Your AI usage — calls per day" action={<span className="text-[11px] text-foreground-subtle">{data.ai.requests24h} in the last 24h</span>} />
            <LineChart aria-label="Your AI calls per day" series={[{ key: "ai", label: "AI calls", points: data.timeline.map((d) => ({ date: d.date, value: d.aiCalls })) }]} height={140} />
          </Card>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-3 lg:col-span-2">
          <SectionTitle icon={CalendarDays} title="Recent activity" action={<Link href="/progress" className={linkClass}>All progress <ArrowRight className="h-3 w-3" /></Link>} />
          {isLoading ? (
            <Skeleton className="h-64" />
          ) : !data?.recentActivity.length ? (
            <EmptyState icon={CalendarDays} title="No progress yet" description="Create a project, then write what you worked on today." />
          ) : (
            <div className="space-y-2">
              {data.recentActivity.map((e) => (
                <EntryCard key={e.id} entry={e} canRetry={canWrite} />
              ))}
            </div>
          )}
        </section>

        <aside className="space-y-6">
          <section className="space-y-3">
            <SectionTitle icon={ListTodo} title="Outstanding items" />
            <Card>{data ? <FollowUpList items={data.followUps} /> : <Skeleton className="h-32" />}</Card>
          </section>
          <section className="space-y-3">
            <SectionTitle icon={CheckCircle2} title="Recent accomplishments" />
            <Card>
              {!data?.recentAccomplishments.length ? (
                <p className="px-4 py-6 text-center text-xs text-foreground-subtle">Nothing recorded in the last 14 days.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.recentAccomplishments.map((a, i) => (
                    <li key={i}>
                      <Link href={`/progress/${a.entryId}`} className="block px-4 py-2.5 text-xs hover:bg-surface-elevated/50">
                        <span className="text-foreground">{a.text}</span>
                        <span className="block text-foreground-subtle">
                          {a.projectName} · {a.workDate}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
          <section className="space-y-3">
            <SectionTitle icon={FileText} title="Recent uploads" action={<Link href="/documents" className={linkClass}>Documents <ArrowRight className="h-3 w-3" /></Link>} />
            <Card>
              {!data?.documents.recent.length ? (
                <p className="px-4 py-6 text-center text-xs text-foreground-subtle">No documents uploaded.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.documents.recent.map((f) => (
                    <li key={f.id} className="space-y-1 px-4 py-2.5 text-xs">
                      <Link href={`/documents?file=${f.id}`} className="block truncate text-foreground hover:text-primary">
                        {f.filename}
                      </Link>
                      <span className="flex items-center gap-2 text-foreground-subtle">
                        {f.projectName} <IngestionBadge ingestion={f.ingestion} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        </aside>
      </div>
    </div>
  );
}
