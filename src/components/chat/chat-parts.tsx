"use client";

import React, { useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

/** "Thinking" row shown while an answer is on its way. */
export function TypingIndicator({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 pl-1" role="status" aria-live="polite">
      <span className="flex h-7 items-center gap-1 rounded-full border border-border bg-surface-elevated px-3" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span key={i} className="chat-dot h-1.5 w-1.5 rounded-full bg-primary" style={{ animationDelay: `${i * 160}ms` }} />
        ))}
      </span>
      <span className="text-xs text-foreground-muted">{label}</span>
    </div>
  );
}

/** Starter questions for an empty chat. */
export function ChatSuggestions({ title, hint, icon, suggestions, onPick }: { title: string; hint: string; icon: React.ReactNode; suggestions: string[]; onPick: (s: string) => void }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">{icon}</span>
      <div className="space-y-1">
        <p className="text-base font-semibold text-foreground">{title}</p>
        <p className="text-sm text-foreground-muted">{hint}</p>
      </div>
      <div className="grid w-full gap-2 sm:grid-cols-2">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-lg border border-border bg-surface-elevated/50 px-3 py-2.5 text-left text-xs leading-snug text-foreground-muted transition hover:-translate-y-px hover:border-border-light hover:text-foreground"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Copies an answer's text; the icon swaps to a check for a moment. */
export function CopyAnswerButton({ text, className }: { text: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={copied ? "Copied" : "Copy answer"}
      onClick={async () => {
        try {
          // Citation markers are for the screen, not for pasting elsewhere.
          await navigator.clipboard.writeText(text.replace(/\s?\[S\d+\]/g, "").replace(/\*\*/g, ""));
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // Clipboard unavailable (permissions or insecure context): nothing to do.
        }
      }}
      className={cn("inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-foreground-subtle transition hover:bg-surface-elevated hover:text-foreground", className)}
    >
      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
