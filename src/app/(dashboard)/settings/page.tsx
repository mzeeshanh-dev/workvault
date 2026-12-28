"use client";

import React, { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/ui/layout";
import { AccountPanel } from "@/components/settings/account-panel";
import { ProfilePanel } from "@/components/settings/profile-panel";
import { GroqCredentialsPanel } from "@/components/settings/groq-credentials-panel";
import { GroqUsagePanel } from "@/components/settings/groq-usage-panel";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "account", label: "Account & sessions" },
  { id: "ai", label: "AI providers" },
  { id: "usage", label: "AI usage" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function SettingsView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get("tab"))?.id ?? "account") as TabId;

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Your account, sessions and Groq AI provider." />

      <div className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => router.replace(`${pathname}?tab=${t.id}`, { scroll: false })}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm transition",
              tab === t.id ? "border-primary text-foreground" : "border-transparent text-foreground-muted hover:text-foreground"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "account" && (
          <div className="space-y-6">
            <ProfilePanel />
            <AccountPanel />
          </div>
        )}
        {tab === "ai" && <GroqCredentialsPanel />}
        {tab === "usage" && <GroqUsagePanel />}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense>
      <SettingsView />
    </Suspense>
  );
}
