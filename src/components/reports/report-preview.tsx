import React from "react";
import Link from "next/link";
import type { ReportPreview } from "@/lib/api/types";
import { formatReportDay, reportCellLines, reportColumnLabel } from "@/lib/reports/report-columns";
import { Badge } from "@/components/ui/feedback";
import { Card } from "@/components/ui/layout";

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="rounded-md border-t-2 border-primary bg-primary/10 px-3 py-2">
      <div className="text-xl font-semibold tabular-nums text-primary">{value}</div>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-foreground-muted">{label}</div>
    </div>
  );
}

/** On-screen version of the report: the same cover facts, summary and rows the exported files contain. */
export function ReportPreviewView({ report }: { report: ReportPreview }) {
  const h = report.highlights;
  const maxModule = Math.max(1, ...h.modules.map((m) => m.entries));
  return (
    <div className="space-y-5" data-testid="report-preview">
      <Card className="overflow-hidden">
        <div className="relative bg-[#1E2420] px-5 py-6">
          <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary">WorkVault · Progress report</div>
          <h2 className="mt-2 text-2xl font-semibold text-white">{report.projectNames.length === 1 ? report.projectNames[0] : "All Projects"}</h2>
          <p className="mt-1 text-sm text-[#E8E4DA]">
            {formatReportDay(report.from)} — {formatReportDay(report.to)}
            {report.moduleName ? ` · Module: ${report.moduleName}` : ""}
          </p>
          <div className="absolute inset-x-0 bottom-0 h-1 bg-primary" />
        </div>
        <div className="grid gap-4 p-5 lg:grid-cols-[1fr_auto]">
          <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">Prepared by</dt>
            <dd>{report.preparedBy.name}</dd>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">Prepared for</dt>
            <dd>{report.preparedFor ?? "—"}</dd>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">Generated</dt>
            <dd>
              {formatReportDay(report.generatedOn)} <span className="text-foreground-subtle">({report.timeZone})</span>
            </dd>
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-foreground-subtle">Layout</dt>
            <dd className="capitalize">
              {report.orientation}
              {report.coverLetter ? " · with cover letter" : ""}
            </dd>
          </dl>
          <div className="grid grid-cols-4 gap-2 self-start">
            <Stat value={report.totals.entries} label="Entries" />
            <Stat value={report.totals.activeDays} label="Days" />
            <Stat value={h.itemsDone} label="Done" />
            <Stat value={h.bugsFixed} label="Bugs fixed" />
          </div>
        </div>
        {(h.modules.length > 0 || h.technologies.length > 0) && (
          <div className="grid gap-4 border-t border-border p-5 md:grid-cols-2">
            {h.modules.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Work by module</h3>
                <ul className="space-y-1.5">
                  {h.modules.map((m) => (
                    <li key={m.name} className="grid grid-cols-[120px_1fr_24px] items-center gap-2 text-xs">
                      <span className="truncate">{m.name}</span>
                      <span className="h-2 rounded bg-surface-elevated">
                        <span className="block h-2 rounded bg-secondary" style={{ width: `${(m.entries / maxModule) * 100}%` }} />
                      </span>
                      <span className="text-right tabular-nums text-foreground-muted">{m.entries}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {h.technologies.length > 0 && (
              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-foreground-subtle">Technologies</h3>
                <div className="flex flex-wrap gap-1.5">
                  {h.technologies.map((t) => (
                    <Badge key={t}>{t}</Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {report.groups.length === 0 && <p className="text-sm text-foreground-muted">No progress was recorded in this period.</p>}
      {report.groups.map((g) => (
        <section key={g.key} className="space-y-2">
          <h3 className="border-l-2 border-primary pl-2 text-sm font-semibold">{g.label}</h3>
          <Card className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#1E2420] text-[10px] uppercase tracking-wider text-white/90">
                <tr>
                  {report.columns.map((c) => (
                    <th key={c} className="px-3 py-2 font-semibold">
                      {reportColumnLabel(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {g.rows.map((r) => (
                  <tr key={r.entryId} className="align-top even:bg-surface-elevated/40">
                    {report.columns.map((c) => (
                      <td key={c} className={c === "date" ? "whitespace-nowrap px-3 py-2 font-medium" : c === "module" ? "px-3 py-2 text-secondary" : "px-3 py-2 text-foreground-muted"}>
                        {c === "date" ? (
                          <Link href={`/progress/${r.entryId}`} className="hover:text-primary">
                            {formatReportDay(r.date)}
                          </Link>
                        ) : (
                          reportCellLines(r, c, report.columns).map((line, i) => (
                            <p key={i} className={c === "summary" ? "text-foreground" : undefined}>
                              {line}
                            </p>
                          ))
                        )}
                        {c === "summary" && !r.aiEnriched && (
                          <Badge className="mt-1" tone="neutral">
                            original note
                          </Badge>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      ))}
      {report.openItems.length > 0 && (
        <section>
          <h3 className="mb-1 border-l-2 border-primary pl-2 text-sm font-semibold">Pending and follow-up items</h3>
          <ul className="list-disc pl-5 text-xs text-foreground-muted">
            {report.openItems.map((o, i) => (
              <li key={i}>
                {formatReportDay(o.date)}
                {report.projectNames.length !== 1 ? ` (${o.project})` : ""}: {o.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {report.documents.length > 0 && (
        <section>
          <h3 className="mb-1 border-l-2 border-primary pl-2 text-sm font-semibold">Documents uploaded in this period</h3>
          <ul className="list-disc pl-5 text-xs text-foreground-muted">
            {report.documents.map((d, i) => (
              <li key={i}>
                {d.filename}
                {report.projectNames.length !== 1 ? ` (${d.project})` : ""} — {formatReportDay(d.uploaded)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
