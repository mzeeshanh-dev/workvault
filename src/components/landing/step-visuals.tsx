import React from "react";
import { Check, GitMerge, History, Lock, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { SAMPLE_ENTRY, type StepId } from "@/components/landing/content";
import { AppWindow, Mono } from "@/components/landing/ui";

/** Product renderings for each "How it works" step, shaped like the real screens. */
export function StepVisual({ id }: { id: StepId }) {
  switch (id) {
    case "capture":
      return <CaptureVisual />;
    case "organize":
      return <OrganizeVisual />;
    case "understand":
      return <UnderstandVisual />;
    case "preserve":
      return <PreserveVisual />;
  }
}

function CaptureVisual() {
  return (
    <AppWindow title="Daily progress · new entry" bodyClassName="space-y-4 p-5">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-md border border-lp-accent/50 bg-lp-accent/10 px-2 py-1 font-mono text-[11px] text-lp-accent">Today</span>
        <span className="rounded-md border border-lp-line px-2 py-1 text-lp-muted">Yesterday</span>
        <span className="ml-auto font-mono text-[11px] text-lp-subtle">{SAMPLE_ENTRY.date}</span>
      </div>
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="rounded-md border border-lp-line px-2 py-1 text-lp-ink">Greenbot</span>
        <span className="rounded-full border border-lp-accent/50 bg-lp-accent/10 px-2.5 py-1 text-lp-accent">Webhooks</span>
        <span className="rounded-full border border-lp-line px-2.5 py-1 text-lp-subtle">Auth</span>
      </div>
      <p className="lp-caret min-h-[7.5rem] rounded-lg border border-lp-line bg-lp-sunken p-4 font-mono text-[13px] leading-relaxed text-lp-ink">
        fixed the webhook retry bug — stripe events were processed twice coz idempotency key was checked AFTER the insert. test bhi likh diya
      </p>
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 text-lp-sage">
          <Check className="h-3.5 w-3.5" aria-hidden /> Original note saved
        </span>
        <span className="rounded-md bg-lp-accent-fill px-3 py-1.5 font-medium text-lp-on-accent">Save progress</span>
      </div>
    </AppWindow>
  );
}

function OrganizeVisual() {
  const lines = [
    { kind: "same", text: "Moved the idempotency check before the write" },
    { kind: "same", text: "Added a unique index on eventId" },
    { kind: "add", text: "Confirmed the refund edge case with QA; no change needed" },
    { kind: "add", text: "Backfilled 41 duplicate events from last week" },
  ];
  return (
    <AppWindow title="Daily progress · same day" bodyClassName="space-y-4 p-5">
      <div className="rounded-lg border border-lp-warn/40 bg-lp-warn/10 p-3 text-xs text-lp-ink">
        <p className="flex items-center gap-1.5 font-medium">
          <GitMerge className="h-3.5 w-3.5 text-lp-warn" aria-hidden /> You already have an entry for {SAMPLE_ENTRY.date} · Webhooks
        </p>
        <div className="mt-2.5 inline-flex rounded-md border border-lp-line bg-lp-surface p-0.5">
          {["Merge", "Replace", "Separate"].map((o) => (
            <span key={o} className={cn("rounded px-2.5 py-1", o === "Merge" ? "bg-lp-sunken text-lp-ink" : "text-lp-subtle")}>
              {o}
            </span>
          ))}
        </div>
      </div>
      <ul className="space-y-1 font-mono text-[12px]">
        {lines.map((l) => (
          <li key={l.text} className={cn("flex gap-2 rounded px-2 py-1.5", l.kind === "add" ? "bg-lp-sage/10 text-lp-ink" : "text-lp-subtle")}>
            <span className={l.kind === "add" ? "text-lp-sage" : ""} aria-hidden>
              {l.kind === "add" ? "+" : "="}
            </span>
            <span className="sr-only">{l.kind === "add" ? "Added:" : "Already in the entry:"}</span>
            {l.text}
          </li>
        ))}
      </ul>
      <Mono>2 new details merged · 2 duplicates skipped · re-structured</Mono>
    </AppWindow>
  );
}

function UnderstandVisual() {
  const k = (s: string) => <span className="text-lp-accent">&quot;{s}&quot;</span>;
  const v = (s: string) => <span className="text-lp-sage">&quot;{s}&quot;</span>;
  return (
    <AppWindow title="enrichment · openai/gpt-oss-120b" bodyClassName="p-5">
      <pre className="overflow-x-auto whitespace-pre-wrap break-words font-mono text-[12px] leading-[1.7] text-lp-muted">
        {"{\n  "}
        {k("summary")}: {v("I fixed duplicate processing of Stripe webhook events…")},{"\n  "}
        {k("workItems")}: [{"\n    { "}
        {k("text")}: {v("Added a unique index on eventId")}, {k("status")}: {v("implemented")}
        {" },\n    { "}
        {k("text")}: {v("Backfill last week's duplicates")}, {k("status")}: {v("planned")}
        {" }\n  ],\n  "}
        {k("bugsFixed")}: [{v("Stripe retries processed the same event twice")}],{"\n  "}
        {k("decisions")}: [{v("Check before write instead of catching duplicate-key errors")}],{"\n  "}
        {k("technologies")}: [{v("Stripe")}, {v("MongoDB")}, {v("Node.js")}]
        {"\n}"}
      </pre>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-lp-line pt-3 text-xs">
        <span className="inline-flex items-center gap-1.5 text-lp-sage">
          <Check className="h-3.5 w-3.5" aria-hidden /> Schema valid
        </span>
        <span className="text-lp-subtle">Statuses kept honest: discussed ≠ done</span>
      </div>
    </AppWindow>
  );
}

function PreserveVisual() {
  const rows = [
    { icon: History, title: "Entry revision 2", meta: "10 Dec 2026 · merged from a second note", tone: "text-lp-ink" },
    { icon: History, title: "Webhooks note · version 4", meta: "10 Dec 2026 · earlier versions restorable", tone: "text-lp-ink" },
    { icon: Lock, title: "Greenbot_API_Spec.pdf", meta: "Private storage · signed 5-minute downloads", tone: "text-lp-ink" },
    { icon: Search, title: "Found by Ask AI", meta: "14 Mar 2027 · “why did I change the webhook handler?”", tone: "text-lp-accent" },
  ];
  return (
    <AppWindow title="Greenbot · history" bodyClassName="p-5">
      <ol className="relative space-y-5 border-l border-lp-line pl-6">
        {rows.map((r) => (
          <li key={r.title} className="relative">
            <span className="absolute -left-[31px] top-0.5 flex h-[22px] w-[22px] items-center justify-center rounded-full border border-lp-line bg-lp-surface">
              <r.icon className={cn("h-3 w-3", r.tone)} aria-hidden />
            </span>
            <p className={cn("text-sm font-medium", r.tone)}>{r.title}</p>
            <p className="mt-0.5 font-mono text-[11px] text-lp-subtle">{r.meta}</p>
          </li>
        ))}
      </ol>
    </AppWindow>
  );
}
