import React from "react";
import Link from "next/link";
import type { ChatSource } from "@/lib/api/types";

/**
 * Minimal, safe renderer for assistant answers: paragraphs, "- " bullets, **bold** and [S#]
 * citation chips that link to the cited record. No HTML is parsed, so model output cannot inject markup.
 */
export function AnswerText({ text, sources }: { text: string; sources: ChatSource[] }) {
  const byRef = new Map(sources.map((s) => [s.ref, s]));
  const inline = (line: string, key: string) =>
    line.split(/(\*\*[^*]+\*\*|\[S\d+\])/g).map((part, i) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
      const ref = /^\[(S\d+)\]$/.exec(part)?.[1];
      if (ref) {
        const s = byRef.get(ref);
        return s ? (
          <Link
            key={`${key}-${i}`}
            href={s.href}
            data-tip={`${s.title}${s.date ? ` · ${s.date}` : ""}`}
            className="mx-0.5 inline-flex items-center rounded bg-primary/15 px-1 text-[10px] font-semibold text-primary hover:bg-primary/25"
          >
            {ref}
          </Link>
        ) : null;
      }
      return <React.Fragment key={`${key}-${i}`}>{part}</React.Fragment>;
    });

  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {text.split(/\n{2,}/).map((block, bi) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l) || !l.trim())) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-5">
              {lines
                .filter((l) => l.trim())
                .map((l, li) => (
                  <li key={li}>{inline(l.replace(/^\s*[-*•]\s+/, ""), `${bi}-${li}`)}</li>
                ))}
            </ul>
          );
        }
        return (
          <p key={bi}>
            {lines.map((l, li) => (
              <React.Fragment key={li}>
                {li > 0 && <br />}
                {inline(l, `${bi}-${li}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
