import React from "react";
import { FileSpreadsheet, FileText, FileType2, Mic, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { FILES, NOTE_VERSIONS, REPORT_FORMATS, WEEK } from "@/components/landing/content";
import { AnswerLine, AppWindow, Mono } from "@/components/landing/ui";

/** A week of daily entries, as the progress timeline lists them. */
export function WeekLog() {
  return (
    <AppWindow title="Daily progress · 7–11 Dec 2026" bodyClassName="divide-y divide-lp-line">
      {WEEK.map((d) => (
        <div key={d.date} className="grid grid-cols-[3.25rem_1fr] gap-4 px-4 py-4 transition-colors hover:bg-lp-sunken/50 sm:grid-cols-[4.5rem_1fr_auto] sm:px-5">
          <div className="font-mono text-[11px] leading-tight text-lp-subtle">
            <span className="block text-lp-ink">{d.day}</span>
            {d.date}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-lp-muted">{d.project}</span>
              <span className="rounded-full border border-lp-line px-2 py-0.5 text-lp-subtle">{d.module}</span>
            </div>
            <p className="mt-1 text-sm text-lp-ink">{d.summary}</p>
          </div>
          <div className="col-start-2 flex items-center gap-1 sm:col-start-3" aria-label={`${d.done} work items done`}>
            {Array.from({ length: 3 }, (_, i) => (
              <span key={i} className={cn("h-1.5 w-4 rounded-full", i < d.done ? "bg-lp-sage" : "bg-lp-line")} aria-hidden />
            ))}
            <span className="ml-1.5 font-mono text-[10px] text-lp-subtle">{d.done} done</span>
          </div>
        </div>
      ))}
    </AppWindow>
  );
}

/** A project note with its version history beside it. */
export function NoteWithVersions() {
  return (
    <AppWindow title="Greenbot · Notes · Webhooks" bodyClassName="grid md:grid-cols-[1fr_15rem]">
      <article className="space-y-3 p-5 md:p-6">
        <Mono>Project documentation</Mono>
        <h4 className="font-display text-2xl text-lp-ink">Webhooks</h4>
        <h5 className="pt-1 text-sm font-semibold text-lp-ink">Retry policy</h5>
        <p className="text-sm leading-relaxed text-lp-muted">Stripe retries a failed delivery for up to three days. Every handler checks the event&apos;s idempotency key before writing, and <code className="rounded bg-lp-sunken px-1 font-mono text-[12px] text-lp-ink">eventId</code> has a unique index.</p>
        <ul className="space-y-1.5 text-sm text-lp-muted">
          {["Verify the signature first", "Check the key, then write", "Return 200 for duplicates"].map((t, i) => (
            <li key={t} className="flex items-center gap-2">
              <span className={cn("flex h-4 w-4 items-center justify-center rounded border text-[10px]", i < 2 ? "border-lp-sage bg-lp-sage/15 text-lp-sage" : "border-lp-line")} aria-hidden>
                {i < 2 ? "✓" : ""}
              </span>
              {t}
            </li>
          ))}
        </ul>
        <p className="pt-1 font-mono text-[11px] text-lp-subtle">Saved automatically · 18:42</p>
      </article>
      <aside className="border-t border-lp-line bg-lp-sunken/40 p-4 md:border-l md:border-t-0" aria-label="Version history">
        <Mono>Versions</Mono>
        <ol className="mt-3 space-y-1">
          {NOTE_VERSIONS.map((v) => (
            <li key={v.v} className={cn("rounded-md border px-3 py-2", v.current ? "border-lp-accent/40 bg-lp-surface" : "border-transparent")}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-lp-ink">v{v.v}</span>
                {v.current ? (
                  <span className="font-mono text-[10px] uppercase text-lp-accent">Current</span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] text-lp-muted">
                    <RotateCcw className="h-3 w-3" aria-hidden /> Restore
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[12px] leading-snug text-lp-muted">{v.label}</p>
              <p className="font-mono text-[10px] text-lp-subtle">{v.when}</p>
            </li>
          ))}
        </ol>
      </aside>
    </AppWindow>
  );
}

const FILE_ICON: Record<string, React.ComponentType<{ className?: string }>> = { PDF: FileText, DOCX: FileType2, XLSX: FileSpreadsheet, MD: FileText };

/** Uploaded documents with where WorkVault found the knowledge inside them. */
export function FileList() {
  return (
    <AppWindow title="Greenbot · Documents" bodyClassName="divide-y divide-lp-line">
      {FILES.map((f) => {
        const Icon = FILE_ICON[f.type] ?? FileText;
        return (
          <div key={f.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 sm:px-5">
            <Icon className="h-4 w-4 shrink-0 text-lp-subtle" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm text-lp-ink">{f.name}</span>
            <span className="rounded border border-lp-line px-1.5 py-0.5 font-mono text-[10px] text-lp-muted">{f.type}</span>
            <span className="hidden font-mono text-[11px] text-lp-subtle sm:inline">{f.size}</span>
            <span className="w-full pl-8 font-mono text-[11px] text-lp-subtle sm:w-auto sm:pl-0">
              {f.knowledge} items · <span className="text-lp-muted">{f.found}</span>
            </span>
          </div>
        );
      })}
    </AppWindow>
  );
}

/** Interview recall: a first-person answer you can say out loud, with what the records do not cover. */
export function InterviewAnswer() {
  return (
    <AppWindow title="Ask AI · Interview recall" bodyClassName="space-y-4 p-5">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-lp-accent/10 px-4 py-2.5 text-sm text-lp-ink">An interviewer asked how I handled duplicate payments.</p>
      </div>
      <div className="flex gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-lp-accent/30 bg-lp-accent/10 text-lp-accent" aria-hidden>
          <Mic className="h-3.5 w-3.5" />
        </span>
        <div className="space-y-2.5 text-[14px] leading-relaxed text-lp-muted">
          <p>
            <AnswerLine text="“Stripe retries webhooks, and our handler processed some events twice [S1]. I moved the idempotency check before the database write and backed it with a unique index on eventId [S1]. I added a regression test for duplicate events, and documented the retry policy for the team [S2].”" />
          </p>
          <p className="rounded-md border border-lp-warn/40 bg-lp-warn/10 px-3 py-2 text-[12px] text-lp-ink">
            <span className="font-medium">Not in your records:</span> how many payments were affected.
          </p>
        </div>
      </div>
    </AppWindow>
  );
}

/** A report's cover page (portrait) and a table page (landscape), with the export formats. */
export function ReportSheets() {
  return (
    <div className="flex max-w-xl flex-col gap-5 xl:max-w-none">
      <div className="grid grid-cols-[0.78fr_1fr] items-end gap-4 sm:gap-5">
        <div className="lp-window aspect-[1/1.414] overflow-hidden rounded-md border border-lp-line bg-[#FBFAF6]" aria-label="Report cover page, portrait">
          <div className="bg-[#1E2420] px-[9%] pb-[9%] pt-[12%]">
            <p className="font-mono text-[7px] uppercase tracking-[0.2em] text-[#D97745] sm:text-[8px]">Progress report</p>
            <p className="mt-1.5 font-display text-[15px] leading-none text-[#F1F0E8] sm:text-xl">Greenbot</p>
            <p className="mt-1.5 font-mono text-[7px] text-[#A0A69B] sm:text-[8px]">1 – 31 Dec 2026 · Webhooks</p>
          </div>
          <div className="space-y-[6%] p-[9%]">
            <div className="grid grid-cols-3 gap-1">
              {[
                ["14", "entries"],
                ["31", "items done"],
                ["6", "bugs fixed"],
              ].map(([n, l]) => (
                <div key={l} className="rounded-sm border border-[#E4DFD3] p-1">
                  <p className="font-display text-[13px] leading-none text-[#1E2420] sm:text-base">{n}</p>
                  <p className="font-mono text-[6px] uppercase text-[#6E746B] sm:text-[7px]">{l}</p>
                </div>
              ))}
            </div>
            <p className="font-mono text-[6px] uppercase tracking-wider text-[#6E8A6B] sm:text-[7px]">Prepared by · your name</p>
            <div className="space-y-1">
              {[100, 92, 96, 70].map((w, i) => (
                <span key={i} className="block h-[3px] rounded-full bg-[#E4DFD3]" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </div>
        <div className="lp-window aspect-[1.414/1] overflow-hidden rounded-md border border-lp-line bg-[#FBFAF6] p-[5%]" aria-label="Report table page, landscape">
          <p className="font-mono text-[6px] uppercase tracking-wider text-[#6E746B] sm:text-[7px]">Greenbot · Progress report · Page 3</p>
          <div className="mt-[4%] overflow-hidden rounded-sm border border-[#E4DFD3]">
            <div className="grid grid-cols-[1fr_1.2fr_3fr_1.6fr] bg-[#1E2420] font-mono text-[6px] uppercase text-[#F1F0E8] sm:text-[7px]">
              {["Date", "Module", "Summary", "Pending"].map((h) => (
                <span key={h} className="px-1 py-1">
                  {h}
                </span>
              ))}
            </div>
            {[0, 1, 2, 3, 4].map((r) => (
              <div key={r} className="grid grid-cols-[1fr_1.2fr_3fr_1.6fr] border-t border-[#E4DFD3]">
                {[60, 70, 92, 55].map((w, c) => (
                  <span key={c} className="px-1 py-[5%]">
                    <span className="block h-[3px] rounded-full bg-[#DCD6C9]" style={{ width: `${w - ((r * 7 + c * 11) % 25)}%` }} />
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Mono className="mr-1">Export</Mono>
        {REPORT_FORMATS.map((f, i) => (
          <span key={f} className={cn("rounded-md border px-2.5 py-1 font-mono text-[11px]", i === 0 ? "border-lp-accent/50 bg-lp-accent/10 text-lp-accent" : "border-lp-line text-lp-muted")}>
            {f}
          </span>
        ))}
        <span className="font-mono text-[11px] text-lp-subtle">· portrait or landscape · optional cover letter</span>
      </div>
    </div>
  );
}
