import React from "react";
import { REPO_URL } from "@/components/landing/content";
import { MainActionLink } from "@/components/landing/header-actions";
import { HeroDemo } from "@/components/landing/hero-demo";
import { ButtonLink, Container, GitHubMark } from "@/components/landing/ui";

const FACTS = ["MIT licensed", "Bring your own Groq key", "Exports PDF, Word, CSV, Markdown"];

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div className="lp-ruled pointer-events-none absolute inset-0" aria-hidden />
      <Container className="relative grid gap-12 pb-20 pt-12 md:pt-16 lg:grid-cols-12 lg:gap-10 lg:pb-28 lg:pt-16">
        <div className="min-w-0 lg:col-span-5 lg:pt-4">
          <p className="lp-enter font-mono text-xs uppercase tracking-[0.14em] text-lp-subtle" style={{ ["--d" as string]: "0ms" }}>
            <span className="mr-2 inline-block h-1.5 w-1.5 -translate-y-px rounded-full bg-lp-accent align-middle" aria-hidden />
            Engineering memory for developers
          </p>
          <h1 id="hero-title" className="lp-enter mt-6 font-display text-[clamp(2.5rem,5vw,4.4rem)] font-normal leading-[0.98] tracking-[-0.025em] text-lp-ink" style={{ ["--d" as string]: "60ms" }}>
            The work log that remembers <em className="text-lp-accent">what you built.</em>
          </h1>
          <p className="lp-enter mt-6 max-w-[34rem] text-lg leading-relaxed text-lp-muted" style={{ ["--d" as string]: "120ms" }}>
            Write a rough note about your day. WorkVault structures it with AI, keeps it beside your project docs, and answers questions about your own work months later, citing the record each answer came from.
          </p>
          <div className="lp-enter mt-8 flex flex-col gap-3 sm:flex-row" style={{ ["--d" as string]: "180ms" }}>
            <MainActionLink withArrow className="w-full sm:w-auto" />
            <ButtonLink href={REPO_URL} external tone="secondary" className="w-full sm:w-auto">
              <GitHubMark /> View on GitHub
            </ButtonLink>
          </div>
          <ul className="lp-enter mt-8 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] uppercase tracking-[0.1em] text-lp-subtle" style={{ ["--d" as string]: "240ms" }}>
            {FACTS.map((f) => (
              <li key={f} className="flex items-center gap-2">
                <span className="h-px w-3 bg-lp-line" aria-hidden />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <div className="lp-enter min-w-0 lg:col-span-7" style={{ ["--d" as string]: "200ms" }}>
          <HeroDemo />
        </div>
      </Container>
    </section>
  );
}
