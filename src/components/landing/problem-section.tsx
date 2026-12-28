import React from "react";
import { PROBLEMS } from "@/components/landing/content";
import { InView } from "@/components/landing/in-view";
import { Container, Mono, SectionHeading } from "@/components/landing/ui";

/** The questions every developer asks about their own past work, laid out as a ledger. */
export function ProblemSection() {
  return (
    <section aria-labelledby="problem-title" className="border-t border-lp-line py-24 md:py-32">
      <Container>
        <SectionHeading
          index="01"
          label="The problem"
          id="problem-title"
          title={
            <>
              Four questions that cost you <em>an afternoon.</em>
            </>
          }
          lead="Your work is spread across commits, chats, tickets and memory. Each question below has an answer somewhere; finding it is the expensive part."
        />
        <InView as="ol" className="mt-14 border-t border-lp-ink/80">
          {PROBLEMS.map((p, i) => (
            <li key={p.question} className="grid gap-4 border-b border-lp-line py-8 md:grid-cols-12 md:gap-8">
              <div className="flex gap-4 md:col-span-6">
                <span className="pt-2 font-mono text-xs text-lp-subtle">{String(i + 1).padStart(2, "0")}</span>
                <p className="font-display text-[clamp(1.4rem,2.4vw,2rem)] leading-tight tracking-[-0.01em] text-lp-ink">“{p.question}”</p>
              </div>
              <div className="pl-8 md:col-span-3 md:pl-0">
                <Mono>Usually</Mono>
                <p className="mt-1.5 text-sm leading-relaxed text-lp-muted">{p.usually}</p>
              </div>
              <div className="pl-8 md:col-span-3 md:pl-0">
                <Mono className="text-lp-accent">In WorkVault</Mono>
                <p className="mt-1.5 text-sm leading-relaxed text-lp-ink">
                  <span className="lp-mark" style={{ ["--d" as string]: `${200 + i * 180}ms` }}>
                    {p.answer}
                  </span>
                </p>
              </div>
            </li>
          ))}
        </InView>
      </Container>
    </section>
  );
}
