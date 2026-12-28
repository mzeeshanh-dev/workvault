"use client";

import React, { useState } from "react";
import { Copy } from "lucide-react";

/** Terminal block with the setup commands and a copy button (checkmark draws on success). */
export function CopyCommand({ lines }: { lines: string[] }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked: the commands are still selectable text.
    }
  };
  return (
    <div className="overflow-hidden rounded-xl border border-lp-line bg-[#0B0D0B] text-[#E6E4DA]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
        <span className="font-mono text-[11px] text-[#8C9287]">Terminal</span>
        <button
          type="button"
          onClick={copy}
          aria-label={copied ? "Commands copied" : "Copy commands"}
          data-no-ripple
          className="lp-btn relative inline-flex h-11 items-center gap-1.5 rounded-md px-2.5 font-mono text-[11px] text-[#B8BDB2] hover:bg-white/5 hover:text-white"
        >
          <span className="relative h-3.5 w-3.5">
            <Copy className="lp-swap absolute inset-0 h-3.5 w-3.5" data-on={String(!copied)} aria-hidden />
            {copied && (
              <svg viewBox="0 0 16 16" className="lp-check absolute inset-0 h-3.5 w-3.5 text-[#8DA58B]" aria-hidden>
                <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-7">
        {lines.map((l) => (
          <div key={l}>
            <span className="select-none text-[#D97745]">$ </span>
            {l}
          </div>
        ))}
      </pre>
    </div>
  );
}
