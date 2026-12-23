"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Columns3, Download, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { api, errorMessage, qs } from "@/lib/api/client";
import type { ProgressColumn, ProgressEntryView, ProgressReportView } from "@/lib/api/types";
import { useAuth } from "@/providers/auth-provider";
import { slugify } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Card, PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { EntryComposer, EntryDraft } from "@/components/progress/entry-composer";
import { AvailableDatePicker } from "@/components/progress/available-date-picker";
import { progressKeys } from "@/components/progress/progress-panel";

function longDate(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

function ColumnsDialog({ report, open, onClose }: { report: ProgressReportView; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [cols, setCols] = useState<Array<ProgressColumn & { optionsText: string }>>([]);

  React.useEffect(() => {
    if (open) setCols(report.columns.map((c) => ({ ...c, optionsText: c.options.join(", ") })));
  }, [open, report.columns]);

  const save = useMutation({
    mutationFn: () =>
      api(`/api/v1/progress-reports/${report._id}`, {
        method: "PATCH",
        body: {
          columns: cols.map((c) => ({
            key: c.key || slugify(c.label).replace(/-/g, "_").slice(0, 40) || `col_${Math.random().toString(36).slice(2, 7)}`,
            label: c.label.trim(),
            kind: c.kind,
            options: c.kind === "select" ? c.optionsText.split(",").map((o) => o.trim()).filter(Boolean) : [],
            aiSummarize: c.kind === "longtext" && c.aiSummarize,
          })),
        },
      }),
    onSuccess: () => {
      toast.success("Columns saved");
      queryClient.invalidateQueries({ queryKey: progressKeys.report(report._id) });
      onClose();
    },
    onError: (err) => toast.error("Could not save columns", errorMessage(err)),
  });

  const update = (i: number, patch: Partial<ProgressColumn & { optionsText: string }>) => setCols((c) => c.map((col, j) => (j === i ? { ...col, ...patch } : col)));
  const move = (i: number, d: number) =>
    setCols((c) => {
      const next = [...c];
      const [item] = next.splice(i, 1);
      next.splice(i + d, 0, item);
      return next;
    });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Report columns"
      description="Date is always the first column. Renaming a column keeps its existing data."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!cols.length || cols.some((c) => !c.label.trim())}>
            Save columns
          </Button>
        </>
      }
    >
      <div className="space-y-2">
        {cols.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_120px] gap-2 rounded-md border border-border p-2 sm:grid-cols-[1.2fr_130px_1.6fr_auto]">
            <Input aria-label="Column name" value={c.label} maxLength={60} onChange={(e) => update(i, { label: e.target.value })} placeholder="Column name" />
            <Select aria-label="Column type" value={c.kind} onChange={(e) => update(i, { kind: e.target.value as ProgressColumn["kind"] })}>
              <option value="select">Dropdown</option>
              <option value="text">Short text</option>
              <option value="longtext">Description</option>
            </Select>
            {c.kind === "select" ? (
              <Input aria-label="Dropdown options" value={c.optionsText} onChange={(e) => update(i, { optionsText: e.target.value })} placeholder="Options, comma separated" />
            ) : c.kind === "longtext" ? (
              <label className="flex items-center gap-2 text-xs text-foreground-muted">
                <input type="checkbox" className="accent-[#D97745]" checked={c.aiSummarize} onChange={(e) => update(i, { aiSummarize: e.target.checked })} /> AI summarizer
              </label>
            ) : (
              <span />
            )}
            <div className="flex justify-end gap-1">
              <Button size="icon" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Move down" disabled={i === cols.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" aria-label="Remove column" onClick={() => setCols((all) => all.filter((_, j) => j !== i))}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
        <Button onClick={() => setCols((c) => [...c, { key: "", label: "", kind: "select", options: [], aiSummarize: false, optionsText: "" }])} disabled={cols.length >= 12}>
          <Plus className="h-3.5 w-3.5" /> Add column
        </Button>
      </div>
    </Dialog>
  );
}

function ExportDialog({ report, open, onClose }: { report: ProgressReportView; open: boolean; onClose: () => void }) {
  const dates = useQuery({ queryKey: progressKeys.dates(report._id), queryFn: () => api<string[]>(`/api/v1/progress-reports/${report._id}/dates`), enabled: open });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [format, setFormat] = useState<"pdf" | "docx">("pdf");

  React.useEffect(() => {
    if (dates.data?.length) {
      setFrom(dates.data[0]);
      setTo(dates.data[dates.data.length - 1]);
    }
  }, [dates.data]);

  const available = dates.data ?? [];
  const count = available.filter((d) => d >= from && d <= to).length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Export progress report"
      description="Only dates that have entries can be chosen."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!from || !to || from > to}
            onClick={() => {
              window.location.assign(`/api/v1/progress-reports/${report._id}/export${qs({ format, from, to })}`);
              onClose();
            }}
          >
            <Download className="h-3.5 w-3.5" /> Export {format.toUpperCase()}
          </Button>
        </>
      }
    >
      {available.length === 0 ? (
        <Alert tone="info">There are no entries to export yet.</Alert>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            <AvailableDatePicker label="Start date" available={available} value={from} max={to} onChange={setFrom} />
            <AvailableDatePicker label="End date" available={available} value={to} min={from} onChange={setTo} />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span className="text-foreground-muted">
              {from} → {to} · {count} day{count === 1 ? "" : "s"} with entries
            </span>
            <div className="flex gap-1" role="radiogroup" aria-label="Format">
              {(["pdf", "docx"] as const).map((f) => (
                <Button key={f} size="sm" variant={format === f ? "primary" : "secondary"} onClick={() => setFormat(f)} aria-pressed={format === f}>
                  {f === "pdf" ? "PDF" : "Word"}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export default function ProgressReportPage() {
  const reportId = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { canWrite, isWorkspaceAdmin } = useAuth();
  const [editing, setEditing] = useState<ProgressEntryView | null>(null);
  const [deleting, setDeleting] = useState<ProgressEntryView | null>(null);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [deleteReport, setDeleteReport] = useState(false);
  const [composerKey, setComposerKey] = useState(0);

  const report = useQuery({ queryKey: progressKeys.report(reportId), queryFn: () => api<ProgressReportView>(`/api/v1/progress-reports/${reportId}`), enabled: !!reportId });
  const entries = useQuery({ queryKey: progressKeys.entries(reportId), queryFn: () => api<ProgressEntryView[]>(`/api/v1/progress-reports/${reportId}/entries`), enabled: !!reportId });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: progressKeys.entries(reportId) });
    queryClient.invalidateQueries({ queryKey: progressKeys.report(reportId) });
    queryClient.invalidateQueries({ queryKey: progressKeys.dates(reportId) });
  };

  const save = useMutation({
    mutationFn: (draft: EntryDraft) =>
      editing
        ? api(`/api/v1/progress-entries/${editing._id}`, { method: "PATCH", body: draft })
        : api(`/api/v1/progress-reports/${reportId}/entries`, { method: "POST", body: draft }),
    onSuccess: () => {
      toast.success(editing ? "Entry updated" : "Entry added");
      setEditing(null);
      setComposerKey((k) => k + 1);
      refresh();
    },
    onError: (err) => toast.error("Could not save entry", errorMessage(err)),
  });

  const remove = useMutation({
    mutationFn: (e: ProgressEntryView) => api(`/api/v1/progress-entries/${e._id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Entry deleted");
      setDeleting(null);
      refresh();
    },
    onError: (err) => toast.error("Delete failed", errorMessage(err)),
  });

  const removeReport = useMutation({
    mutationFn: () => api(`/api/v1/progress-reports/${reportId}`, { method: "DELETE" }),
    onSuccess: () => {
      const project = report.data?.projectId;
      queryClient.removeQueries({ queryKey: ["progress"] });
      router.replace(typeof project === "object" && project ? `/projects/${project._id}` : "/projects");
    },
  });

  const grouped = useMemo(() => {
    const map = new Map<string, ProgressEntryView[]>();
    for (const e of entries.data ?? []) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return Array.from(map.entries());
  }, [entries.data]);

  if (report.isError) {
    return (
      <Alert tone="danger" title="Progress report unavailable">
        {errorMessage(report.error)}
      </Alert>
    );
  }
  if (!report.data) return <Skeleton className="h-96" />;

  const r = report.data;
  const project = typeof r.projectId === "object" ? r.projectId : null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={
          <Link href={project ? `/projects/${project._id}` : "/projects"} className="inline-flex items-center gap-1.5 text-xs text-foreground-muted hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" /> {project?.name ?? "Project"}
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            {r.title}
            <Badge tone="secondary" className="capitalize">
              {r.cadence}
            </Badge>
          </span>
        }
        description="One row per piece of work. Write in your own words; use AI summarize for professional wording."
        actions={
          <>
            {canWrite && (
              <Button onClick={() => setColumnsOpen(true)}>
                <Columns3 className="h-3.5 w-3.5" /> Columns
              </Button>
            )}
            <Button variant="primary" onClick={() => setExportOpen(true)}>
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
            {isWorkspaceAdmin && (
              <Button variant="danger" size="icon" aria-label="Delete report" onClick={() => setDeleteReport(true)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </>
        }
      />

      {canWrite && !editing && <EntryComposer key={composerKey} report={r} onSave={(d) => save.mutate(d)} saving={save.isPending} />}

      {entries.isLoading ? (
        <Skeleton className="h-48" />
      ) : grouped.length === 0 ? (
        <EmptyState icon={Sparkles} title="No entries yet" description="Add today's work above. Each entry is saved with its date; export any range of dates later." />
      ) : (
        <div className="space-y-5">
          {grouped.map(([date, list]) => (
            <section key={date} aria-label={longDate(date)} className="space-y-2">
              <h2 className="sticky top-12 z-10 bg-background/95 py-1 text-sm font-semibold text-foreground lg:top-0">{longDate(date)}</h2>
              <Card className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm" data-testid="progress-table">
                  <thead className="border-b border-border bg-surface-elevated/50 text-xs text-foreground-subtle">
                    <tr>
                      {r.columns.map((c) => (
                        <th key={c.key} className={c.kind === "longtext" ? "w-1/2 px-3 py-2 font-medium" : "px-3 py-2 font-medium"}>
                          {c.label}
                        </th>
                      ))}
                      <th className="px-3 py-2">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {list.map((e) =>
                      editing?._id === e._id ? (
                        <tr key={e._id}>
                          <td colSpan={r.columns.length + 1} className="p-2">
                            <EntryComposer
                              report={r}
                              initial={{ date: e.date, values: e.values, originalValues: e.originalValues ?? {}, details: e.details }}
                              onSave={(d) => save.mutate(d)}
                              onCancel={() => setEditing(null)}
                              saving={save.isPending}
                            />
                          </td>
                        </tr>
                      ) : (
                        <tr key={e._id} className="align-top hover:bg-surface-elevated/40">
                          {r.columns.map((c) => (
                            <td key={c.key} className="whitespace-pre-wrap px-3 py-2 text-foreground">
                              {e.values[c.key] || <span className="text-foreground-subtle">—</span>}
                              {e.originalValues?.[c.key] && (
                                <Badge tone="primary" className="ml-1.5 align-middle">
                                  <span data-tip="Rewritten by AI summarizer">AI</span>
                                </Badge>
                              )}
                            </td>
                          ))}
                          <td className="px-2 py-2">
                            {canWrite && (
                              <div className="flex justify-end gap-1">
                                <Button size="icon" variant="ghost" aria-label="Edit entry" onClick={() => setEditing(e)}>
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button size="icon" variant="ghost" aria-label="Delete entry" onClick={() => setDeleting(e)}>
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </Card>
            </section>
          ))}
        </div>
      )}

      <ColumnsDialog report={r} open={columnsOpen} onClose={() => setColumnsOpen(false)} />
      <ExportDialog report={r} open={exportOpen} onClose={() => setExportOpen(false)} />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting)}
        loading={remove.isPending}
        title="Delete entry?"
        description="This progress entry will be permanently deleted."
        confirmLabel="Delete"
      />
      <ConfirmDialog
        open={deleteReport}
        onClose={() => setDeleteReport(false)}
        onConfirm={() => removeReport.mutate()}
        loading={removeReport.isPending}
        title="Delete progress report?"
        description="The report and all of its entries will be permanently deleted."
        confirmLabel="Delete report"
        confirmText={r.title}
      />
    </div>
  );
}
