"use client";

import React, { useEffect, useRef } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/feedback";

interface ChatComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  maxLength: number;
  loading?: boolean;
  /** Controls shown at the bottom left of the composer (scope, mode). */
  toolbar?: React.ReactNode;
}

const MAX_HEIGHT = 200;

/**
 * The message box shared by every chat: grows with its text up to a limit, sends on Enter
 * (Shift+Enter for a new line), and shows the character count only near the limit.
 */
export function ChatComposer({ value, onChange, onSubmit, placeholder, ariaLabel, maxLength, loading, toolbar }: ChatComposerProps) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  const canSend = !!value.trim() && !loading;
  const nearLimit = value.length > maxLength * 0.8;

  return (
    <form
      className="border-t border-border bg-surface/60 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSend) onSubmit(value);
      }}
    >
      <div className="rounded-xl border border-border bg-surface-elevated transition focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
        <textarea
          ref={ref}
          value={value}
          rows={1}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value.slice(0, maxLength))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSubmit(value);
            }
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="chat-scroll block max-h-[200px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-sm leading-relaxed text-foreground placeholder:text-foreground-subtle focus:outline-none"
        />
        <div className="flex items-center gap-2 px-2 pb-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{toolbar}</div>
          {nearLimit && (
            <span className={cn("text-[10px] tabular-nums", value.length >= maxLength ? "text-danger" : "text-foreground-subtle")}>
              {value.length}/{maxLength}
            </span>
          )}
          <span className="hidden text-[10px] text-foreground-subtle sm:inline">Enter to send · Shift+Enter for a new line</span>
          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-white transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface disabled:text-foreground-subtle"
          >
            {loading ? <Spinner className="h-3.5 w-3.5" /> : <ArrowUp className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </form>
  );
}
