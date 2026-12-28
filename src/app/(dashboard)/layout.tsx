"use client";

import React, { Suspense, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-provider";
import { homePathFor, isAllowedFor } from "@/lib/auth/areas";
import { Sidebar } from "@/components/layout/sidebar";
import { Spinner } from "@/components/ui/feedback";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  // UX redirect only — every API route independently re-checks authentication.
  useEffect(() => {
    if (!isLoading && !user) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
    } else if (user && pathname && !isAllowedFor(user.systemRole, pathname)) {
      // Super Admins live in the admin console; normal users in their workspace.
      router.replace(homePathFor(user.systemRole));
    }
  }, [user, isLoading, router, pathname]);

  const misplaced = !!user && !!pathname && !isAllowedFor(user.systemRole, pathname);
  if (isLoading || !user || misplaced) {
    return (
      <div className="flex h-screen items-center justify-center gap-3 bg-background text-sm text-foreground-muted">
        <Spinner className="text-primary" />
        Loading workspace…
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
      <Suspense fallback={<aside className="hidden w-60 shrink-0 border-r border-border bg-surface lg:block" />}>
        <Sidebar />
      </Suspense>
      <main className="min-w-0 flex-1 overflow-y-auto px-4 pb-16 pt-16 sm:px-6 lg:pt-6 print:overflow-visible print:p-0">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
