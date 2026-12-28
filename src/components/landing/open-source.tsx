import React from "react";
import { ArrowUpRight } from "lucide-react";
import { DEPLOY_DOC_URL, DOCS_URL, INSTALL_COMMANDS, LICENSE_URL, REPO_URL, SETUP_DOC_URL, STACK } from "@/components/landing/content";
import { CopyCommand } from "@/components/landing/copy-command";
import { ButtonLink, Container, GitHubMark, Mono, SectionHeading } from "@/components/landing/ui";

const PRINCIPLES = [
  { title: "Your data, your database", text: "Run it against your own MongoDB and Cloudinary accounts; your records stay in them." },
  { title: "Your AI keys", text: "Each user adds their own Groq keys, encrypted at rest and rotated round-robin." },
  { title: "Read every line", text: "Docs for each subsystem, unit, integration and end-to-end tests, and an audit of what was verified." },
];

export function OpenSource() {
  return (
    <section id="open-source" aria-labelledby="oss-title" className="border-t border-lp-line py-24 md:py-32">
      <Container className="grid gap-14 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <SectionHeading
            index="05"
            label="Open source"
            id="oss-title"
            title={
              <>
                MIT licensed. <em>Yours</em> to run and change.
              </>
            }
            lead="WorkVault is a Next.js app you can read, run locally, deploy to Vercel or fork. The repository includes the docs, the tests and the reasoning behind each decision."
          />
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <ButtonLink href={REPO_URL} external>
              <GitHubMark /> View on GitHub
            </ButtonLink>
            <ButtonLink href={DOCS_URL} external tone="secondary">
              Read the docs <ArrowUpRight className="h-4 w-4" aria-hidden />
            </ButtonLink>
          </div>
          <dl className="mt-12 space-y-6">
            {PRINCIPLES.map((p) => (
              <div key={p.title} className="border-l border-lp-line pl-5">
                <dt className="text-sm font-medium text-lp-ink">{p.title}</dt>
                <dd className="mt-1 text-sm leading-relaxed text-lp-muted">{p.text}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="min-w-0 space-y-8 lg:col-span-7 lg:pt-28">
          <div>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <Mono>Run it locally</Mono>
              <a href={SETUP_DOC_URL} target="_blank" rel="noopener noreferrer" className="lp-link inline-flex min-h-[44px] items-center text-xs text-lp-accent">
                Local setup guide
              </a>
            </div>
            <CopyCommand lines={INSTALL_COMMANDS} />
            <p className="mt-3 text-sm text-lp-muted">
              Needs Node.js 20.11+ and MongoDB. Deploying?{" "}
              <a href={DEPLOY_DOC_URL} target="_blank" rel="noopener noreferrer" className="lp-link text-lp-accent">
                Read the Vercel guide
              </a>
              .
            </p>
          </div>
          <div>
            <Mono>Built with</Mono>
            <ul className="mt-3 grid grid-cols-1 border-l border-t border-lp-line sm:grid-cols-2">
              {STACK.map((s) => (
                <li key={s.name} className="border-b border-r border-lp-line px-4 py-3">
                  <p className="text-sm font-medium text-lp-ink">{s.name}</p>
                  <p className="text-xs text-lp-subtle">{s.role}</p>
                </li>
              ))}
              <li className="border-b border-r border-lp-line px-4 py-3">
                <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer" className="lp-link inline-flex min-h-[32px] items-center text-sm font-medium text-lp-accent">
                  MIT licence
                </a>
                <p className="text-xs text-lp-subtle">Use it, change it, ship it</p>
              </li>
            </ul>
          </div>
        </div>
      </Container>
    </section>
  );
}
