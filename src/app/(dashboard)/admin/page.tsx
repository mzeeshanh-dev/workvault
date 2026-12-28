"use client";

import React, { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Activity, BarChart3, Bot, Cpu, LayoutDashboard, ScrollText, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Alert } from "@/components/ui/feedback";
import { PageHeader } from "@/components/ui/layout";
import { RangePicker } from "@/components/admin/admin-shared";
import { OverviewTab } from "@/components/admin/overview-tab";
import { UsersTab } from "@/components/admin/users-tab";
import { ActivityTab } from "@/components/admin/activity-tab";
import { TrafficTab } from "@/components/admin/traffic-tab";
import { AiUsageTab } from "@/components/admin/ai-usage-tab";
import { LogsTab } from "@/components/admin/logs-tab";
import { AssistantTab } from "@/components/admin/assistant-tab";
import { UserDetailDialog } from "@/components/admin/user-detail-dialog";

const TABS = [
  { key: "overview", label: "Overview", icon: LayoutDashboard, ranged: true },
  { key: "users", label: "Users", icon: Users },
  { key: "activity", label: "Activity", icon: Activity },
  { key: "traffic", label: "Traffic", icon: BarChart3, ranged: true },
  { key: "ai", label: "AI usage", icon: Cpu, ranged: true },
  { key: "logs", label: "Logs", icon: ScrollText },
  { key: "assistant", label: "Assistant", icon: Bot },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** Super Admin console: platform health, users, activity, traffic, AI usage, logs and an ops assistant. */
function AdminConsole() {
  const { user } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.key === params?.get("tab"))?.key ?? "overview") as TabKey;
  const [days, setDays] = useState(30);
  const [openUser, setOpenUser] = useState<string | null>(null);

  if (user?.systemRole !== "SUPER_ADMIN") {
    return <Alert tone="danger" title="Not available">Platform administration requires the Super Admin role.</Alert>;
  }

  const go = (key: TabKey) => router.replace(`${pathname}?tab=${key}`, { scroll: false });
  const current = TABS.find((t) => t.key === tab)!;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Admin console"
        description="Platform health, people, activity, traffic and AI usage. Metadata only — users' notes, progress text and keys stay private."
        actions={"ranged" in current && current.ranged ? <RangePicker days={days} onChange={setDays} /> : undefined}
      />
      <nav className="chat-scroll -mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Admin sections">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => go(t.key)}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm transition-colors",
              tab === t.key ? "bg-primary/15 text-primary" : "text-foreground-muted hover:bg-surface-elevated hover:text-foreground"
            )}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </nav>

      <div role="tabpanel">
        {tab === "overview" && <OverviewTab days={days} onOpenUser={setOpenUser} />}
        {tab === "users" && <UsersTab onOpenUser={setOpenUser} />}
        {tab === "activity" && <ActivityTab onOpenUser={setOpenUser} />}
        {tab === "traffic" && <TrafficTab days={days} />}
        {tab === "ai" && <AiUsageTab days={days} onOpenUser={setOpenUser} />}
        {tab === "logs" && <LogsTab />}
        {tab === "assistant" && <AssistantTab />}
      </div>

      <UserDetailDialog userId={openUser} onClose={() => setOpenUser(null)} />
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense>
      <AdminConsole />
    </Suspense>
  );
}
