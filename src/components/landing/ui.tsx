import React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, type DemoStatus } from "@/components/landing/content";

/** Page width and side padding shared by every section, so all content edges line up. */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1200px] px-5 sm:px-8", className)}>{children}</div>;
}

/** Mono section index + serif heading + lead paragraph. */
export function SectionHeading({ index, label, id, title, lead, className }: { index: string; label: string; id: string; title: React.ReactNode; lead?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("max-w-2xl", className)}>
      <p className="font-mono text-xs uppercase tracking-[0.14em] text-lp-subtle">
        <span className="text-lp-accent">{index}</span> / {label}
      </p>
      <h2 id={id} className="mt-4 font-display text-[clamp(2rem,4vw,3.25rem)] font-normal leading-[1.05] tracking-[-0.02em] text-lp-ink">
        {title}
      </h2>
      {lead && <p className="mt-5 max-w-[60ch] text-base leading-relaxed text-lp-muted md:text-lg">{lead}</p>}
    </div>
  );
}

type ButtonTone = "primary" | "secondary";

const BUTTON: Record<ButtonTone, string> = {
  primary: "bg-lp-accent-fill text-lp-on-accent hover:bg-lp-accent-fill/90 border border-transparent",
  secondary: "border border-lp-line bg-lp-surface text-lp-ink hover:border-lp-ink/30",
};

/** A link styled as a button; external links open in a new tab. */
export function ButtonLink({ href, tone = "primary", className, children, external, ...rest }: { href: string; tone?: ButtonTone; className?: string; children: React.ReactNode; external?: boolean } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const cls = cn("lp-btn inline-flex h-11 items-center justify-center gap-2 rounded-md px-5 text-sm font-medium", BUTTON[tone], className);
  if (external)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} {...rest}>
        {children}
      </a>
    );
  return (
    <Link href={href} className={cls} {...rest}>
      {children}
    </Link>
  );
}

/** The official GitHub mark (monochrome, inherits the text colour). */
export function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("h-4 w-4", className)} fill="currentColor" aria-hidden>
      <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
    </svg>
  );
}

/** An app window frame around a product rendering, with an optional "Sample data" tag. */
export function AppWindow({ title, children, className, sample = true, bodyClassName }: { title: string; children: React.ReactNode; className?: string; sample?: boolean; bodyClassName?: string }) {
  return (
    <div className={cn("lp-window overflow-hidden rounded-xl border border-lp-line bg-lp-surface", className)}>
      <div className="flex h-10 items-center gap-3 border-b border-lp-line px-4">
        <span className="flex gap-1.5" aria-hidden>
          <span className="h-2.5 w-2.5 rounded-full bg-lp-line" />
          <span className="h-2.5 w-2.5 rounded-full bg-lp-line" />
          <span className="h-2.5 w-2.5 rounded-full bg-lp-line" />
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-lp-subtle">{title}</span>
        {sample && <span className="shrink-0 rounded border border-lp-line px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-lp-subtle">Sample data</span>}
      </div>
      <div className={bodyClassName}>{children}</div>
    </div>
  );
}

const STATUS_TONE: Record<DemoStatus, string> = {
  implemented: "text-lp-sage border-lp-sage/40 bg-lp-sage/10",
  in_progress: "text-lp-warn border-lp-warn/40 bg-lp-warn/10",
  investigated: "text-lp-muted border-lp-line bg-lp-sunken",
  planned: "text-lp-muted border-lp-line bg-lp-sunken",
  unresolved: "text-lp-accent border-lp-accent/40 bg-lp-accent/10",
};

/** A work-item status as the app labels it. */
export function StatusPill({ status }: { status: DemoStatus }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wide", STATUS_TONE[status])}>{STATUS_LABEL[status]}</span>;
}

/** Small mono label used for dates, fields and metadata. */
export function Mono({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("font-mono text-[11px] uppercase tracking-[0.12em] text-lp-subtle", className)}>{children}</span>;
}

/** Renders "**bold**" and "[S1]" citation chips from sample answer text. */
export function AnswerLine({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|\[S\d+\])/g).map((part, i) => {
        if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={i} className="font-semibold text-lp-ink">{part.slice(2, -2)}</strong>;
        if (/^\[S\d+\]$/.test(part)) return <span key={i} className="mx-0.5 rounded bg-lp-accent/15 px-1 font-mono text-[10px] font-semibold text-lp-accent">{part.slice(1, -1)}</span>;
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
}
