"use client";

import React, { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-provider";
import { homePathFor } from "@/lib/auth/areas";
import { LogoMark } from "@/components/brand/logo";

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const checked = useRef(false);

  // Only the first answer counts: after a sign-in on this page the form handles the redirect itself.
  useEffect(() => {
    if (isLoading || checked.current) return;
    checked.current = true;
    if (user) router.replace(homePathFor(user.systemRole));
  }, [isLoading, user, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <LogoMark className="h-10 w-10" />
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
