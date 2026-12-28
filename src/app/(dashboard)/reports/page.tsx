"use client";

import React, { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Download, FileText, Mail, RectangleHorizontal, RectangleVertical } from "lucide-react";
import { api, downloadFile, errorMessage, qs } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type { ReportFormat, ReportGrouping, ReportOrientation, ReportPreview } from "@/lib/api/types";
import { reportPeriods } from "@/lib/time/periods";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useProjectModules } from "@/hooks/use-project-options";
import { Button } from "@/components/ui/button";
import { ChipGroup, Segmented } from "@/components/ui/choice";
import { Field, Input, Select } from "@/components/ui/form";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { Card, PageHeader } from "@/components/ui/layout";
import { ProjectSelect } from "@/components/ui/project-select";
import { DatePicker } from "@/components/ui/date-picker";
import { useToast } from "@/components/ui/toast";
import { ReportPreviewView } from "@/components/reports/report-preview";

const FORMATS: Array<{ value: ReportFormat; label: string }> = [
  { value: "pdf", label: "PDF" },
  { value: "docx", label: "Word" },
  { value: "csv", label: "Excel (CSV)" },
  { value: "md", label: "Markdown" },
];

/**
 * Progress reports from saved entries. Pick a period with one click; the preview updates as
 * options change, and the download uses exactly what is previewed.
 */
export default function ReportsPage() {
  const periods = useMemo(() => reportPeriods(), []);
  const [periodKey, setPeriodKey] = useState("this-week");
  const [projectId, setProjectId] = useState("");
  const [moduleName, setModuleName] = useState("");
  const [from, setFrom] = useState(periods[1].from);
  const [to, setTo] = useState(periods[1].to);
  const [grouping, setGrouping] = useState<ReportGrouping>("daily");
  const [orientation, setOrientation] = useState<ReportOrientation>("landscape");
  const [preparedFor, setPreparedFor] = useState("");
  const [coverLetter, setCoverLetter] = useState(true);
  const [format, setFormat] = useState<ReportFormat>("pdf");
  const [downloading, setDownloading] = useState(false);
  const toast = useToast();
  const modules = useProjectModules(projectId);

  const invalid = !from || !to || from > to;
  const params = useMemo(
    () => ({ projectId, moduleName: projectId ? moduleName : "", from, to, grouping, orientation, preparedFor: preparedFor.trim(), coverLetter: String(coverLetter) }),
    [projectId, moduleName, from, to, grouping, orientation, preparedFor, coverLetter]
  );
  const previewParams = useDebouncedValue(params, 350);

  const preview = useQuery({
    queryKey: queryKeys.reports.preview(previewParams),
    queryFn: () => api<ReportPreview>(`/api/v1/reports${qs({ ...previewParams, format: "json" })}`),
    enabled: !invalid,
    placeholderData: keepPreviousData,
  });

  const pickPeriod = (key: string) => {
    const p = periods.find((x) => x.key === key);
    if (!p) return;
    setPeriodKey(key);
    setFrom(p.from);
    setTo(p.to);
  };

  const download = async (fmt: ReportFormat = format) => {
    setDownloading(true);
    try {
      const name = await downloadFile(`/api/v1/reports${qs({ ...params, format: fmt })}`, `progress-report.${fmt}`);
      toast.success("Report downloaded", name);
    } catch (err) {
      toast.error("Export failed", errorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Professional progress reports from your saved entries — cover page, cover letter, summary and the columns your project uses."
        actions={
          <Button variant="primary" size="md" disabled={invalid} loading={downloading} onClick={() => download()} data-testid="report-download">
            <Download className="h-4 w-4" /> Download {FORMATS.find((f) => f.value === format)?.label}
          </Button>
        }
      />

      <Card className="space-y-4 p-4">
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-foreground-muted">Period</span>
          <ChipGroup
            aria-label="Report period"
            value={periodKey}
            onChange={pickPeriod}
            options={[...periods.map((p) => ({ value: p.key, label: p.label })), { value: "custom", label: "Custom" }]}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Project" htmlFor="report-project">
            <ProjectSelect
              id="report-project"
              value={projectId}
              onChange={(id) => {
                setProjectId(id);
                setModuleName("");
              }}
              allLabel="All projects"
            />
          </Field>
          {modules.length > 0 && (
            <Field label="Module" htmlFor="report-module">
              <Select id="report-module" value={moduleName} onChange={(e) => setModuleName(e.target.value)}>
                <option value="">All modules</option>
                {modules.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="From" htmlFor="report-from">
            <DatePicker
              id="report-from"
              value={from}
              max={to}
              onChange={(d) => {
                setFrom(d);
                setPeriodKey("custom");
              }}
            />
          </Field>
          <Field label="To" htmlFor="report-to">
            <DatePicker
              id="report-to"
              value={to}
              min={from}
              onChange={(d) => {
                setTo(d);
                setPeriodKey("custom");
              }}
            />
          </Field>
          <Field label="Group by" htmlFor="report-grouping">
            <Select id="report-grouping" value={grouping} onChange={(e) => setGrouping(e.target.value as ReportGrouping)}>
              <option value="daily">Day</option>
              <option value="weekly">Week</option>
              <option value="monthly">Month</option>
            </Select>
          </Field>
        </div>

        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-border pt-4">
          <Field label="Prepared for (optional)" htmlFor="report-for" className="w-full sm:w-72">
            <Input id="report-for" value={preparedFor} maxLength={120} onChange={(e) => setPreparedFor(e.target.value)} placeholder="e.g. Project Steering Committee" />
          </Field>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground-muted">Page layout</span>
            <Segmented
              aria-label="Page orientation"
              value={orientation}
              onChange={setOrientation}
              options={[
                { value: "landscape", label: <><RectangleHorizontal className="h-3.5 w-3.5" /> Landscape</> },
                { value: "portrait", label: <><RectangleVertical className="h-3.5 w-3.5" /> Portrait</> },
              ]}
            />
          </div>
          <label className="flex h-9 cursor-pointer items-center gap-2 text-sm text-foreground-muted">
            <input type="checkbox" checked={coverLetter} onChange={(e) => setCoverLetter(e.target.checked)} className="h-4 w-4 accent-[#D97745]" />
            <Mail className="h-4 w-4 text-primary" /> Include cover letter
          </label>
          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground-muted">File type</span>
            <Segmented aria-label="Export format" value={format} onChange={setFormat} options={FORMATS.map((f) => ({ value: f.value, label: f.label }))} />
          </div>
        </div>
        {invalid && <p className="text-xs text-danger">The start date must be on or before the end date.</p>}
      </Card>

      {preview.isError && <Alert tone="danger" title="Could not build report">{errorMessage(preview.error)}</Alert>}
      {preview.isLoading && <Skeleton className="h-64" />}
      {preview.data && (
        <div className={preview.isFetching ? "opacity-70 transition-opacity" : "transition-opacity"}>
          <ReportPreviewView report={preview.data} />
        </div>
      )}
      {preview.data && preview.data.totals.entries > 0 && (
        <div className="flex justify-center">
          <Button variant="primary" size="md" loading={downloading} onClick={() => download()}>
            <FileText className="h-4 w-4" /> Download this report
          </Button>
        </div>
      )}
    </div>
  );
}
