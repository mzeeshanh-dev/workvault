"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ClipboardList, Plus } from "lucide-react";
import { api, errorMessage } from "@/lib/api/client";
import type { ProgressReportView } from "@/lib/api/types";
import { formatDate } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Dialog } from "@/components/ui/dialog";
import { Card } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";

export const progressKeys = {
  reports: (projectId: string) => ["progress", "reports", projectId] as const,
  report: (id: string) => ["progress", "report", id] as const,
  entries: (id: string) => ["progress", "entries", id] as const,
  dates: (id: string) => ["progress", "dates", id] as const,
};

/** Progress reports of a project (daily / weekly / monthly), each with its own columns. */
export function ProgressPanel({ projectId }: { projectId: string }) {
  const { canWrite } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("Daily Progress Report");
  const [cadence, setCadence] = useState<"daily" | "weekly" | "monthly">("daily");

  const reports = useQuery({
    queryKey: progressKeys.reports(projectId),
    queryFn: () => api<ProgressReportView[]>(`/api/v1/projects/${projectId}/progress-reports`),
  });

  const create = useMutation({
    mutationFn: () => api<ProgressReportView>(`/api/v1/projects/${projectId}/progress-reports`, { method: "POST", body: { title: title.trim(), cadence } }),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: progressKeys.reports(projectId) });
      setCreating(false);
      router.push(`/progress/${r._id}`);
    },
    onError: (err) => toast.error("Could not create report", errorMessage(err)),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-foreground-muted">Log work by date in your own words; the AI summarizer turns it into professional wording. Export any date range to PDF or Word.</p>
        {canWrite && (
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" /> New progress report
          </Button>
        )}
      </div>

      {reports.isError ? (
        <Alert tone="danger">{errorMessage(reports.error)}</Alert>
      ) : reports.isLoading ? (
        <Skeleton className="h-32" />
      ) : !reports.data?.length ? (
        <EmptyState
          icon={ClipboardList}
          title="No progress reports yet"
          description="Create a daily (or weekly) progress report. Columns default to Module, Member, Stakeholder, Status and Description — you can change them."
          action={
            canWrite && (
              <Button variant="primary" onClick={() => setCreating(true)}>
                <Plus className="h-3.5 w-3.5" /> Create report
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {reports.data.map((r) => (
            <Link key={r._id} href={`/progress/${r._id}`} className="group rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
              <Card className="flex h-full flex-col gap-2 p-4 transition group-hover:border-border-light">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-foreground group-hover:text-primary">{r.title}</span>
                  <Badge tone="secondary" className="capitalize">
                    {r.cadence}
                  </Badge>
                </div>
                <p className="text-xs text-foreground-muted">Columns: Date, {r.columns.map((c) => c.label).join(", ")}</p>
                <p className="mt-auto flex items-center gap-1.5 text-[11px] text-foreground-subtle">
                  <CalendarDays className="h-3 w-3" /> {r.entries ?? 0} entries{r.lastDate ? ` · last ${formatDate(`${r.lastDate}T12:00:00`)}` : ""}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New progress report"
        footer={
          <>
            <Button onClick={() => setCreating(false)}>Cancel</Button>
            <Button variant="primary" onClick={() => create.mutate()} loading={create.isPending} disabled={!title.trim()}>
              Create
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Title" htmlFor="report-title">
            <Input id="report-title" data-autofocus value={title} maxLength={150} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Cadence" htmlFor="report-cadence" hint="How often entries are expected. Every entry still has its own date.">
            <Select id="report-cadence" value={cadence} onChange={(e) => setCadence(e.target.value as typeof cadence)}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </Select>
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
