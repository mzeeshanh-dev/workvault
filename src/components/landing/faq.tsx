import React from "react";
import { Plus } from "lucide-react";
import { FAQ } from "@/components/landing/content";
import { Container, SectionHeading } from "@/components/landing/ui";

/** Questions and answers; native <details>, so it works without JavaScript and with the keyboard. */
export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t border-lp-line bg-lp-surface/40 py-24 md:py-32">
      <Container className="grid gap-12 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <SectionHeading index="06" label="FAQ" id="faq-title" title="Questions, answered plainly." />
        </div>
        <div className="border-t border-lp-ink/80 lg:col-span-8">
          {FAQ.map((f, i) => (
            <details key={f.q} className="lp-faq group border-b border-lp-line" name="faq" open={i === 0}>
              <summary className="flex min-h-[64px] cursor-pointer list-none items-center justify-between gap-6 py-5 text-left">
                <span className="font-display text-xl text-lp-ink md:text-2xl">{f.q}</span>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-lp-line text-lp-muted transition-colors group-hover:border-lp-ink/30 group-hover:text-lp-ink">
                  <Plus className="lp-faq-icon h-4 w-4" aria-hidden />
                </span>
              </summary>
              <p className="max-w-[62ch] pb-6 pr-12 text-base leading-relaxed text-lp-muted">{f.a}</p>
            </details>
          ))}
        </div>
      </Container>
    </section>
  );
}
