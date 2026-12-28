"use client";

import React, { useState } from "react";
import { ArrowLeft, ArrowRight, Bot, CalendarDays, FileText, FolderKanban, LayoutDashboard, NotebookPen } from "lucide-react";
import { cn } from "@/lib/utils";
import { SAMPLE_ENTRY } from "@/components/landing/content";
import { MainActionLink } from "@/components/landing/header-actions";
import { Container, Mono, SectionHeading, StatusPill } from "@/components/landing/ui";

const APP_NAV = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "projects", label: "Projects", icon: FolderKanban },
  { id: "progress", label: "Daily progress", icon: CalendarDays },
  { id: "notes", label: "Notes", icon: NotebookPen },
  { id: "assistant", label: "Ask AI", icon: Bot },
  { id: "reports", label: "Reports", icon: FileText },
] as const;

type AppArea = (typeof APP_NAV)[number]["id"];

const TOUR: { title: string; hint: string; area: AppArea; pane: React.ComponentType }[] = [
  { title: "Pick a project", hint: "Projects keep their own modules, entries, notes and files.", area: "projects", pane: ProjectsPane },
  { title: "Write today's entry", hint: "Date and project are filled in. Type and save.", area: "progress", pane: WritePane },
  { title: "Read the summary", hint: "Structured from your note in a few seconds.", area: "progress", pane: SummaryPane },
  { title: "Open the docs", hint: "How the system works, kept apart from the daily log.", area: "notes", pane: DocsPane },
  { title: "See your month", hint: "Every day you recorded, at a glance.", area: "dashboard", pane: MonthPane },
  { title: "Generate a report", hint: "Pick a period and a format. One click to download.", area: "reports", pane: ReportPane },
];

/** A click-through of a working day in WorkVault, on local sample data. */
export function ProductTour() {
  const [step, setStep] = useState(0);
  const current = TOUR[step];
  const Pane = current.pane;
  const last = step === TOUR.length - 1;

  return (
    <section id="tour" aria-labelledby="tour-title" className="border-t border-lp-line bg-lp-surface/40 py-24 md:py-32">
      <Container>
        <SectionHeading index="04" label="Product tour" id="tour-title" title="A working day, in six clicks." lead="Step through the app as it works, using sample data that stays in your browser. Nothing here is saved or sent." />

        <div className="mt-14 overflow-hidden rounded-xl border border-lp-line bg-lp-surface lp-window">
          {/* Step strip (all widths) */}
          <ol className="lp-no-scrollbar flex overflow-x-auto border-b border-lp-line" aria-label="Tour steps">
            {TOUR.map((t, i) => (
              <li key={t.title} className="min-w-[9.5rem] flex-1">
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  aria-current={i === step ? "step" : undefined}
                  data-no-ripple
                  className={cn("relative flex h-14 w-full items-center gap-2 px-4 text-left text-xs transition-colors", i === step ? "bg-lp-sunken/60 text-lp-ink" : "text-lp-subtle hover:text-lp-ink")}
                >
                  <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border font-mono text-[10px]", i < step ? "border-lp-sage bg-lp-sage/15 text-lp-sage" : i === step ? "border-lp-accent text-lp-accent" : "border-lp-line")}>{i < step ? "✓" : i + 1}</span>
                  <span className="truncate">{t.title}</span>
                  <span className={cn("absolute inset-x-0 bottom-0 h-0.5 bg-lp-accent transition-transform duration-300", i === step ? "scale-x-100" : "scale-x-0")} aria-hidden />
                </button>
              </li>
            ))}
          </ol>

          <div className="grid md:grid-cols-[13rem_1fr]">
            {/* App sidebar, showing where in the app this step happens */}
            <nav aria-label="App areas (demo)" className="hidden border-r border-lp-line p-3 md:block">
              <p className="px-2 pb-3 pt-1 font-display text-lg text-lp-ink">WorkVault</p>
              <ul className="space-y-0.5">
                {APP_NAV.map((n) => (
                  <li key={n.id} className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] transition-colors", n.id === current.area ? "bg-lp-accent/10 text-lp-accent" : "text-lp-subtle")}>
                    <n.icon className="h-4 w-4" aria-hidden />
                    {n.label}
                  </li>
                ))}
              </ul>
            </nav>

            <div className="flex min-h-[420px] flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-lp-line px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-lp-ink">{current.title}</p>
                  <p className="text-xs text-lp-subtle">{current.hint}</p>
                </div>
                <span className="rounded border border-lp-line px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-lp-subtle">Sample data</span>
              </div>
              <div key={step} className="lp-stage flex-1 p-5" aria-live="polite">
                <Pane />
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-lp-line px-5 py-3">
                <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0} className="lp-btn inline-flex h-11 items-center gap-1.5 rounded-md px-3 text-sm text-lp-muted hover:text-lp-ink disabled:pointer-events-none disabled:opacity-40">
                  <ArrowLeft className="h-4 w-4" aria-hidden /> Back
                </button>
                <span className="font-mono text-[11px] text-lp-subtle">
                  {step + 1} / {TOUR.length}
                </span>
                {last ? (
                  <MainActionLink className="h-11" withArrow />
                ) : (
                  <button type="button" onClick={() => setStep((s) => s + 1)} className="lp-btn inline-flex h-11 items-center gap-1.5 rounded-md bg-lp-accent-fill px-4 text-sm font-medium text-lp-on-accent">
                    Next step <ArrowRight className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}

function ProjectsPane() {
  const projects = [
    { name: "Greenbot", desc: "Seller automation API", modules: ["Auth", "Billing", "Webhooks"], entries: 46, selected: true },
    { name: "Crop Monitor", desc: "Sensor ingestion and field reports", modules: ["Ingest", "Reports"], entries: 23 },
    { name: "Portfolio site", desc: "Personal site, Next.js", modules: [], entries: 7 },
  ];
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {projects.map((p) => (
        <li key={p.name} className={cn("rounded-lg border p-4", p.selected ? "border-lp-accent/60 bg-lp-accent/5" : "border-lp-line")}>
          <p className="font-medium text-lp-ink">{p.name}</p>
          <p className="mt-0.5 text-xs text-lp-muted">{p.desc}</p>
          <div className="mt-3 flex min-h-[1.5rem] flex-wrap gap-1">
            {p.modules.length ? (
              p.modules.map((m) => (
                <span key={m} className="rounded-full border border-lp-line px-2 py-0.5 text-[11px] text-lp-subtle">
                  {m}
                </span>
              ))
            ) : (
              <span className="text-[11px] text-lp-subtle">No modules</span>
            )}
          </div>
          <p className="mt-3 font-mono text-[11px] text-lp-subtle">{p.entries} entries</p>
        </li>
      ))}
    </ul>
  );
}

function WritePane() {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-md border border-lp-accent/50 bg-lp-accent/10 px-2 py-1 font-mono text-[11px] text-lp-accent">Today · {SAMPLE_ENTRY.date}</span>
        <span className="rounded-md border border-lp-line px-2 py-1 text-lp-ink">{SAMPLE_ENTRY.project}</span>
        <span className="rounded-full border border-lp-accent/50 bg-lp-accent/10 px-2.5 py-1 text-lp-accent">{SAMPLE_ENTRY.module}</span>
      </div>
      <p className="whitespace-pre-line rounded-lg border border-lp-line bg-lp-sunken p-4 font-mono text-[13px] leading-relaxed text-lp-ink">{SAMPLE_ENTRY.raw}</p>
      <div className="flex justify-end">
        <span className="rounded-md bg-lp-accent-fill px-3 py-2 text-sm font-medium text-lp-on-accent">Save progress</span>
      </div>
    </div>
  );
}

function SummaryPane() {
  return (
    <div className="space-y-4">
      <div>
        <Mono>Summary</Mono>
        <p className="mt-1.5 text-[15px] leading-relaxed text-lp-ink">{SAMPLE_ENTRY.summary}</p>
      </div>
      <ul className="divide-y divide-lp-line rounded-lg border border-lp-line">
        {SAMPLE_ENTRY.workItems.map((w) => (
          <li key={w.text} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] text-lp-ink">
            {w.text}
            <StatusPill status={w.status} />
          </li>
        ))}
      </ul>
      <p className="text-xs text-lp-subtle">Bugs fixed: {SAMPLE_ENTRY.bugsFixed[0]}</p>
    </div>
  );
}

function DocsPane() {
  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
      <article className="space-y-2.5">
        <p className="font-display text-2xl text-lp-ink">Webhooks</p>
        <p className="text-sm font-semibold text-lp-ink">Retry policy</p>
        <p className="text-sm leading-relaxed text-lp-muted">Stripe retries a failed delivery for up to three days. Handlers check the idempotency key before writing; eventId is unique.</p>
        <p className="text-sm font-semibold text-lp-ink">Local testing</p>
        <p className="text-sm leading-relaxed text-lp-muted">Forward events with the Stripe CLI to /api/webhooks/stripe and replay one twice to confirm it is ignored.</p>
      </article>
      <div className="rounded-lg border border-lp-line p-3 text-xs">
        <Mono>Versions</Mono>
        <ul className="mt-2 space-y-1.5 text-lp-muted">
          <li className="text-lp-ink">v4 · current</li>
          <li>v3 · 2 Dec</li>
          <li>v2 · 21 Nov</li>
          <li>v1 · 21 Nov</li>
        </ul>
      </div>
    </div>
  );
}

function MonthPane() {
  // December 2026 starts on a Tuesday; weekdays with sample entries are marked.
  const recorded = new Set([1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21, 22, 23]);
  const cells: (number | null)[] = [null, ...Array.from({ length: 31 }, (_, i) => i + 1)];
  return (
    <div className="grid gap-6 sm:grid-cols-[auto_1fr] sm:items-start">
      <div>
        <Mono>December 2026</Mono>
        <div className="mt-3 grid grid-cols-7 gap-1.5 text-center font-mono text-[10px] text-lp-subtle">
          {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
          {cells.map((d, i) => (
            <span key={i} className={cn("flex h-7 w-7 items-center justify-center rounded", d === null ? "" : recorded.has(d) ? "bg-lp-sage/25 text-lp-ink" : "bg-lp-sunken")}>
              {d ?? ""}
            </span>
          ))}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-lp-line bg-lp-line text-sm">
        {[
          ["Days recorded", "17"],
          ["Work items done", "31"],
          ["Open follow-ups", "4"],
          ["Projects", "2"],
        ].map(([k, v]) => (
          <div key={k} className="bg-lp-surface p-3">
            <dt className="text-xs text-lp-subtle">{k}</dt>
            <dd className="mt-1 font-display text-2xl text-lp-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ReportPane() {
  const row = (label: string, options: string[], selected: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 text-xs text-lp-subtle">{label}</span>
      {options.map((o) => (
        <span key={o} className={cn("rounded-md border px-2.5 py-1 text-xs", o === selected ? "border-lp-accent/50 bg-lp-accent/10 text-lp-accent" : "border-lp-line text-lp-muted")}>
          {o}
        </span>
      ))}
    </div>
  );
  return (
    <div className="space-y-3">
      {row("Period", ["This week", "Last week", "This month", "Last month"], "This month")}
      {row("Format", ["PDF", "Word", "CSV", "Markdown"], "PDF")}
      {row("Layout", ["Landscape", "Portrait"], "Landscape")}
      {row("Cover letter", ["On", "Off"], "On")}
      <p className="pt-2 text-sm text-lp-muted">In the app, this downloads a PDF built from your saved entries for 1–31 December, with a cover page, a letter in your voice and one table row per entry.</p>
    </div>
  );
}
