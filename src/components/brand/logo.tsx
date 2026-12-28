import React from "react";
import { cn } from "@/lib/utils";

/** WorkVault's mark: a terminal prompt (›_) on the app's dark surface. Same artwork as `src/app/icon.svg`. */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("h-8 w-8 shrink-0", className)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <rect width="64" height="64" rx="14" fill="#181D19" />
      <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" fill="none" stroke="#303830" strokeWidth="3" />
      <path d="M17 21l12 11-12 11" fill="none" stroke="#D97745" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M33 44h15" fill="none" stroke="#F1F0E8" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

/** Mark plus the product name. */
export function Logo({ className, markClassName, showName = true }: { className?: string; markClassName?: string; showName?: boolean }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark className={markClassName} />
      {showName && <span className="text-sm font-semibold tracking-tight text-foreground">WorkVault</span>}
    </span>
  );
}
