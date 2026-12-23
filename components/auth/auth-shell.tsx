import React from "react";
import { Terminal } from "lucide-react";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface-elevated text-primary">
            <Terminal className="h-5 w-5" />
          </span>
          <div>
            <p className="text-lg font-semibold tracking-tight text-foreground">WorkVault</p>
            <p className="text-xs text-foreground-muted">Engineering documentation workspace</p>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-surface p-6 shadow-xl sm:p-8">
          <h1 className="text-lg font-semibold text-foreground">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-foreground-muted">{subtitle}</p>
          {children}
        </div>
        <div className="mt-5 text-center text-sm text-foreground-muted">{footer}</div>
      </div>
    </div>
  );
}

/** Only same-site relative paths are accepted as post-login destinations (no open redirects). */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/dashboard";
  return raw;
}
