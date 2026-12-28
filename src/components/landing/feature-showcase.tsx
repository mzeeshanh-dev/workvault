import React from "react";
import { cn } from "@/lib/utils";
import { FileList, InterviewAnswer, NoteWithVersions, ReportSheets, WeekLog } from "@/components/landing/feature-visuals";
import { Container, Mono, SectionHeading } from "@/components/landing/ui";

interface Chapter {
  id: string;
  label: string;
  title: React.ReactNode;
  body: string;
  points: { name: string; text: string }[];
  visual: React.ReactNode;
  /** Visual on the left at desktop widths. */
  flip?: boolean;
}

const CHAPTERS: Chapter[] = [
  {
    id: "progress",
    label: "Daily progress",
    title: "A dated record of what you did, per project.",
    body: "One entry per day, per project and module. Your words stay as written; the AI's structure sits beside them, clearly labelled.",
    points: [
      { name: "Daily work logs", text: "Today is preselected, and writing twice on one day merges into one entry." },
      { name: "AI summaries", text: "A summary, work items with statuses, bugs, decisions and pending work, written in your voice." },
    ],
    visual: <WeekLog />,
  },
  {
    id: "knowledge",
    label: "Project knowledge",
    title: (
      <>
        Docs say how it works. Progress says <em>what happened.</em>
      </>
    ),
    body: "Project documentation is kept apart from the daily log, so neither buries the other. Uploaded files are read for what they actually say, and where.",
    points: [
      { name: "Project documentation", text: "Rich-text notes with templates and autosave." },
      { name: "Version history", text: "Manual saves and 10-minute autosave checkpoints become versions you can restore, and a restore can be undone." },
      { name: "Document management", text: "PDF, Word, Excel, CSV, Markdown and text, stored privately; knowledge is linked to its page, section or rows." },
    ],
    visual: (
      <div className="space-y-5">
        <NoteWithVersions />
        <FileList />
      </div>
    ),
    flip: true,
  },
  {
    id: "recall",
    label: "Recall and reports",
    title: "Ask your records. Hand in the report.",
    body: "Ask AI answers from your entries, documents and notes only, and says when they don't cover something. Reports are built from the same saved entries.",
    points: [
      { name: "Engineering memory", text: "Cited answers for one project or all; Interview recall turns them into something you can say out loud." },
      { name: "Progress reports", text: "Daily, weekly, monthly or any range, with a cover page and letter, as PDF, Word, CSV or Markdown." },
    ],
    visual: (
      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr] xl:items-end">
        <InterviewAnswer />
        <ReportSheets />
      </div>
    ),
  },
];

/** The product's capabilities in three chapters, each with its own composition. */
export function FeatureShowcase() {
  return (
    <section id="features" aria-labelledby="features-title" className="border-t border-lp-line py-24 md:py-32">
      <Container>
        <SectionHeading index="03" label="Features" id="features-title" title="Everything you did, kept where you can find it." lead="Seven capabilities, built around one rule: the record you wrote is the source of truth. AI organises it and never replaces it." />
        <div className="mt-20 space-y-24 md:space-y-32">
          {CHAPTERS.map((c, i) => (
            <article key={c.id} aria-labelledby={`chapter-${c.id}`} className="grid gap-10 lg:grid-cols-12 lg:gap-12">
              <div className={cn("lg:col-span-4", c.flip && "lg:order-2")}>
                <Mono>
                  <span className="text-lp-accent">{String.fromCharCode(65 + i)}</span> · {c.label}
                </Mono>
                <h3 id={`chapter-${c.id}`} className="mt-4 font-display text-[clamp(1.75rem,3vw,2.5rem)] leading-[1.08] tracking-[-0.015em] text-lp-ink">
                  {c.title}
                </h3>
                <p className="mt-4 text-base leading-relaxed text-lp-muted">{c.body}</p>
                <dl className="mt-8 divide-y divide-lp-line border-y border-lp-line">
                  {c.points.map((p) => (
                    <div key={p.name} className="py-4">
                      <dt className="text-sm font-medium text-lp-ink">{p.name}</dt>
                      <dd className="mt-1 text-sm leading-relaxed text-lp-muted">{p.text}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <div className={cn("min-w-0 lg:col-span-8", c.flip && "lg:order-1")}>{c.visual}</div>
            </article>
          ))}
        </div>
      </Container>
    </section>
  );
}
