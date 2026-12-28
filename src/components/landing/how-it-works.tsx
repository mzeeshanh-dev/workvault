"use client";

import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { STEPS, type StepId } from "@/components/landing/content";
import { StepVisual } from "@/components/landing/step-visuals";
import { Container, SectionHeading } from "@/components/landing/ui";

/**
 * Four steps beside one sticky product view (desktop). The step nearest the middle of the
 * screen is active (IntersectionObserver, no scroll handlers); clicking a step activates it too.
 * On smaller screens every step shows its own view inline.
 */
export function HowItWorks() {
  const [active, setActive] = useState<StepId>("capture");
  const refs = useRef<Map<StepId, HTMLElement>>(new Map());

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive((e.target as HTMLElement).dataset.step as StepId);
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    refs.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <section id="how-it-works" aria-labelledby="how-title" className="border-t border-lp-line bg-lp-surface/40 py-24 md:py-32">
      <Container>
        <SectionHeading index="02" label="How it works" id="how-title" title={<>From a rough note to a record you can <em>trust.</em></>} lead="Four steps, and you only do the first one. The rest happens when you press save." />
        <div className="mt-16 grid gap-12 lg:grid-cols-12 lg:gap-10">
          <ol className="min-w-0 space-y-6 lg:col-span-5 lg:space-y-0">
            {STEPS.map((s, i) => {
              const on = active === s.id;
              return (
                <li
                  key={s.id}
                  data-step={s.id}
                  ref={(el) => {
                    if (el) refs.current.set(s.id, el);
                  }}
                  className="lg:flex lg:min-h-[52vh] lg:items-center"
                >
                  <button
                    type="button"
                    onClick={() => setActive(s.id)}
                    aria-current={on ? "step" : undefined}
                    data-no-ripple
                    className={cn("group w-full border-l-2 py-2 pl-6 text-left transition-colors duration-300", on ? "border-lp-accent" : "border-lp-line hover:border-lp-ink/30")}
                  >
                    <span className={cn("font-mono text-xs transition-colors", on ? "text-lp-accent" : "text-lp-subtle")}>{String(i + 1).padStart(2, "0")}</span>
                    <span className={cn("mt-2 block font-display text-3xl tracking-[-0.01em] transition-colors md:text-4xl", on ? "text-lp-ink" : "text-lp-ink lg:text-lp-subtle")}>{s.title}</span>
                    <span className={cn("mt-3 block max-w-[46ch] text-base leading-relaxed transition-colors", on ? "text-lp-muted" : "text-lp-muted lg:text-lp-subtle")}>{s.body}</span>
                  </button>
                  <div className="mt-6 lg:hidden">
                    <StepVisual id={s.id} />
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="hidden lg:col-span-7 lg:block">
            <div className="sticky top-[calc(50vh-210px)]">
              <div key={active} className="lp-stage" aria-live="polite">
                <StepVisual id={active} />
              </div>
            </div>
          </div>
        </div>
      </Container>
    </section>
  );
}
