"use client";

import React, { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CornerDownRight, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { SAMPLE_ANSWER, SAMPLE_ENTRY, SAMPLE_QUESTION } from "@/components/landing/content";
import { AnswerLine, AppWindow, Mono, StatusPill } from "@/components/landing/ui";

type Stage = "note" | "structured" | "recall";

const STAGES: { id: Stage; label: string }[] = [
  { id: "note", label: "Raw note" },
  { id: "structured", label: "Structured" },
  { id: "recall", label: "Recall" },
];

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Types `text` out over about `ms` milliseconds (instant under reduced motion). */
function useTypedText(text: string, active: boolean, ms = 900): { shown: string; done: boolean } {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!active) return setCount(0);
    if (prefersReducedMotion()) return setCount(text.length);
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const n = Math.min(text.length, Math.round(((now - start) / ms) * text.length));
      setCount(n);
      if (n < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, active, ms]);
  return { shown: text.slice(0, count), done: count >= text.length };
}

/**
 * The hero's product demonstration: one real-shaped entry goes from a rough note to structured
 * insights to a cited answer. Runs entirely in the browser on sample data; nothing is sent.
 */
export function HeroDemo() {
  const [stage, setStage] = useState<Stage>("note");
  const [working, setWorking] = useState(false);
  const [visited, setVisited] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const structure = () => {
    if (working) return;
    setWorking(true);
    timer.current = window.setTimeout(() => {
      setWorking(false);
      setStage("structured");
      setVisited(true);
    }, prefersReducedMotion() ? 0 : 850);
  };

  const go = (s: Stage) => {
    window.clearTimeout(timer.current);
    setWorking(false);
    setStage(s);
    if (s !== "note") setVisited(true);
  };

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const next = (index + delta + STAGES.length) % STAGES.length;
    go(STAGES[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <AppWindow title={`workvault / ${SAMPLE_ENTRY.project.toLowerCase()} / daily-progress`} className="w-full" bodyClassName="flex flex-col">
      <div role="tablist" aria-label="Demo steps" className="grid grid-cols-3 border-b border-lp-line">
        {STAGES.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabRefs.current[i] = el;
            }}
            role="tab"
            id={`demo-tab-${s.id}`}
            aria-selected={stage === s.id}
            aria-controls="demo-panel"
            tabIndex={stage === s.id ? 0 : -1}
            onClick={() => go(s.id)}
            onKeyDown={(e) => onTabKey(e, i)}
            data-no-ripple
            className={cn(
              "relative flex h-11 items-center justify-center gap-2 text-xs transition-colors",
              stage === s.id ? "text-lp-ink" : "text-lp-subtle hover:text-lp-ink"
            )}
          >
            <span className="font-mono text-[10px] text-lp-accent">0{i + 1}</span>
            {s.label}
            <span className={cn("absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-lp-accent transition-transform duration-300", stage === s.id ? "scale-x-100" : "scale-x-0")} aria-hidden />
          </button>
        ))}
      </div>

      <div id="demo-panel" role="tabpanel" aria-labelledby={`demo-tab-${stage}`} className="relative flex min-h-[460px] flex-col p-4 sm:min-h-[430px] sm:p-6" aria-live="polite">
        {stage === "note" && <NoteStage working={working} onStructure={structure} pulse={!visited} />}
        {stage === "structured" && <StructuredStage onNext={() => go("recall")} />}
        {stage === "recall" && <RecallStage onRestart={() => go("note")} />}
      </div>
    </AppWindow>
  );
}

function EntryMeta() {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-md border border-lp-line bg-lp-sunken px-2 py-1 font-mono text-[11px] text-lp-ink">{SAMPLE_ENTRY.date}</span>
      <span className="rounded-md border border-lp-line px-2 py-1 text-lp-ink">{SAMPLE_ENTRY.project}</span>
      {["Webhooks", "Auth", "Billing"].map((m) => (
        <span key={m} className={cn("rounded-full border px-2.5 py-1", m === SAMPLE_ENTRY.module ? "border-lp-accent/50 bg-lp-accent/10 text-lp-accent" : "border-lp-line text-lp-subtle")}>
          {m}
        </span>
      ))}
    </div>
  );
}

function NoteStage({ working, onStructure, pulse }: { working: boolean; onStructure: () => void; pulse: boolean }) {
  return (
    <div className="flex flex-1 flex-col gap-4">
      <EntryMeta />
      <div className={cn("relative flex-1 overflow-hidden rounded-lg border border-lp-line bg-lp-sunken p-4 font-mono text-[13px] leading-relaxed text-lp-ink transition-opacity", working && "opacity-70")}>
        <p className="whitespace-pre-line break-words">{SAMPLE_ENTRY.raw}</p>
        {working && <span className="pointer-events-none absolute inset-x-0 top-0 h-full animate-pulse bg-gradient-to-b from-lp-accent/10 to-transparent" aria-hidden />}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Mono>Original note · saved first</Mono>
        <button
          type="button"
          onClick={onStructure}
          disabled={working}
          className={cn("lp-btn inline-flex h-11 items-center gap-2 rounded-md bg-lp-accent-fill px-4 text-sm font-medium text-lp-on-accent disabled:opacity-80", pulse && !working && "lp-pulse")}
        >
          <Sparkles className={cn("h-4 w-4", working && "animate-spin")} aria-hidden />
          {working ? "Structuring…" : "Structure with AI"}
        </button>
      </div>
    </div>
  );
}

function StructuredStage({ onNext }: { onNext: () => void }) {
  const { shown, done } = useTypedText(SAMPLE_ENTRY.summary, true, 800);
  return (
    <div className="flex flex-col gap-4">
      <EntryMeta />
      <div>
        <Mono>Summary</Mono>
        <p className={cn("mt-1.5 min-h-[3.2em] text-[15px] leading-relaxed text-lp-ink", !done && "lp-caret")}>{shown}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
        <div>
          <Mono>Work items</Mono>
          <ul className="mt-2 space-y-1.5">
            {SAMPLE_ENTRY.workItems.map((w, i) => (
              <li key={w.text} className="lp-stage flex items-start gap-2 text-[13px] text-lp-ink" style={{ ["--d" as string]: `${500 + i * 110}ms` }}>
                {w.status === "implemented" ? (
                  <svg viewBox="0 0 16 16" className="lp-check mt-0.5 h-4 w-4 shrink-0 text-lp-sage" aria-hidden>
                    <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full border border-lp-subtle" aria-hidden />
                )}
                <span className="min-w-0 flex-1">{w.text}</span>
                <StatusPill status={w.status} />
              </li>
            ))}
          </ul>
        </div>
        <div className="lp-stage space-y-3" style={{ ["--d" as string]: "900ms" }}>
          <div>
            <Mono>Decision</Mono>
            <p className="mt-1 text-[13px] text-lp-muted">{SAMPLE_ENTRY.decisions[0]}</p>
          </div>
          <div>
            <Mono>Technologies</Mono>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {SAMPLE_ENTRY.technologies.map((t) => (
                <span key={t} className="rounded border border-lp-line px-1.5 py-0.5 font-mono text-[11px] text-lp-muted">
                  {t}
                </span>
              ))}
            </div>
          </div>
          <div>
            <Mono>Pending</Mono>
            <ul className="mt-1 space-y-0.5 text-[13px] text-lp-muted">
              {SAMPLE_ENTRY.pending.map((p) => (
                <li key={p} className="flex gap-1.5">
                  <CornerDownRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lp-subtle" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-lp-line pt-3">
        <span className="inline-flex items-center gap-1.5 text-xs text-lp-subtle">
          <Check className="h-3.5 w-3.5 text-lp-sage" aria-hidden /> Validated · your original note is kept beside it
        </span>
        <button type="button" onClick={onNext} className="lp-btn inline-flex h-11 items-center gap-1.5 rounded-md border border-lp-line px-3 text-sm text-lp-ink hover:border-lp-ink/30">
          Ask about it later <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function RecallStage({ onRestart }: { onRestart: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <p className="lp-stage max-w-[85%] rounded-2xl rounded-br-md bg-lp-accent/10 px-4 py-2.5 text-sm text-lp-ink">{SAMPLE_QUESTION}</p>
      </div>
      <div className="lp-stage space-y-3" style={{ ["--d" as string]: "350ms" }}>
        <Mono>Ask AI · Greenbot · 2 tool calls</Mono>
        <p className="text-[15px] leading-relaxed text-lp-muted">
          <AnswerLine text={SAMPLE_ANSWER.lead} />
        </p>
        <ul className="space-y-1 text-[14px] text-lp-muted">
          {SAMPLE_ANSWER.bullets.map((b) => (
            <li key={b} className="flex gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-lp-subtle" aria-hidden />
              <span>
                <AnswerLine text={b} />
              </span>
            </li>
          ))}
        </ul>
      </div>
      <ul className="lp-stage divide-y divide-lp-line rounded-lg border border-lp-line" style={{ ["--d" as string]: "650ms" }}>
        {SAMPLE_ANSWER.sources.map((s) => (
          <li key={s.ref} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-xs">
            <span className="rounded bg-lp-accent/15 px-1 font-mono text-[10px] font-semibold text-lp-accent">{s.ref}</span>
            <span className="font-medium text-lp-ink">{s.title}</span>
            <span className="text-lp-subtle">
              {s.kind} · {s.meta}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <button type="button" onClick={onRestart} className="lp-btn inline-flex h-11 items-center rounded-md px-3 text-sm text-lp-muted hover:text-lp-ink">
          Replay from the note
        </button>
      </div>
    </div>
  );
}
