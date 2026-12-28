import React from "react";
import Link from "next/link";
import { LogoMark } from "@/components/brand/logo";
import { DOCS_URL, LICENSE_URL, REPO_URL } from "@/components/landing/content";
import { MainActionLink } from "@/components/landing/header-actions";
import { Container, GitHubMark } from "@/components/landing/ui";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "#how-it-works", label: "How it works" },
      { href: "#features", label: "Features" },
      { href: "#tour", label: "Product tour" },
      { href: "#faq", label: "FAQ" },
    ],
  },
  {
    title: "Project",
    links: [
      { href: REPO_URL, label: "GitHub", external: true },
      { href: DOCS_URL, label: "Documentation", external: true },
      { href: LICENSE_URL, label: "MIT licence", external: true },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/register", label: "Create an account" },
      { href: "/login", label: "Sign in" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-lp-line">
      <Container className="py-20">
        <div className="flex flex-col gap-8 border-b border-lp-line pb-16 md:flex-row md:items-end md:justify-between">
          <p className="max-w-3xl font-display text-[clamp(2rem,4.5vw,3.5rem)] leading-[1.02] tracking-[-0.02em] text-lp-ink">
            Start keeping the record <em className="text-lp-accent">today</em>, while you still remember it.
          </p>
          <MainActionLink withArrow className="w-full shrink-0 md:w-auto" />
        </div>
        <div className="grid gap-10 pt-12 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Link href="/" className="inline-flex min-h-[44px] items-center gap-2.5" aria-label="WorkVault home">
              <LogoMark className="h-8 w-8" />
              <span className="font-display text-xl text-lp-ink">WorkVault</span>
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-lp-muted">An open-source engineering memory: daily progress, project docs and documents, searchable with cited answers.</p>
          </div>
          {COLUMNS.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-lp-subtle">{c.title}</p>
              <ul className="mt-4 space-y-1">
                {c.links.map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      {...("external" in l && l.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      className="inline-flex min-h-[44px] items-center text-sm text-lp-muted transition-colors hover:text-lp-ink lg:min-h-[32px]"
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-3 border-t border-lp-line pt-6 text-xs text-lp-subtle sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Muhammad Zeeshan Haider. Released under the MIT licence.</p>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-2 hover:text-lp-ink">
            <GitHubMark className="h-3.5 w-3.5" /> mzeeshanh-dev/workvault
          </a>
        </div>
      </Container>
    </footer>
  );
}
