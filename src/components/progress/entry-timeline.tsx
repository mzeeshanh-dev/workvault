"use client";

import React from "react";
import { CalendarDays } from "lucide-react";
import { errorMessage } from "@/lib/api/client";
import type { ProgressEntry } from "@/lib/api/types";
import { useAuth } from "@/providers/auth-provider";
import { useProgressEntries, ProgressFilters } from "@/hooks/use-progress";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Pager } from "@/components/ui/layout";
import { EntryCard } from "@/components/progress/entry-card";

function groupByDate(entries: ProgressEntry[]): Array<{ date: string; entries: ProgressEntry[] }> {
  const groups: Array<{ date: string; entries: ProgressEntry[] }> = [];
  for (const e of entries) {
    const last = groups[groups.length - 1];
    if (last?.date === e.workDate) last.entries.push(e);
    else groups.push({ date: e.workDate, entries: [e] });
  }
  return groups;
}

function dayLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Paginated, date-grouped timeline of progress entries for the given filters. */
export function EntryTimeline({ filters, onPage, showProject = true }: { filters: ProgressFilters; onPage: (page: number) => void; showProject?: boolean }) {
  const { canWrite } = useAuth();
  const { data, isLoading, isError, error } = useProgressEntries(filters);

  if (isError) return <Alert tone="danger" title="Could not load progress">{errorMessage(error)}</Alert>;
  if (isLoading) return <Skeleton className="h-64" />;
  if (!data?.data.length) {
    return <EmptyState icon={CalendarDays} title="No progress recorded" description={filters.q || filters.from || filters.to ? "Nothing matches these filters." : "Write your first daily note above."} />;
  }

  return (
    <div className="space-y-6">
      {groupByDate(data.data).map((group) => (
        <section key={group.date} className="space-y-2">
          <h3 className="sticky top-0 z-10 -mx-1 bg-background/95 px-1 py-1 text-xs font-semibold uppercase tracking-wide text-foreground-subtle backdrop-blur">{dayLabel(group.date)}</h3>
          {group.entries.map((entry) => (
            <EntryCard key={entry.id} entry={entry} showProject={showProject} canRetry={canWrite} />
          ))}
        </section>
      ))}
      <Pager pagination={data.pagination} onPage={onPage} />
    </div>
  );
}
