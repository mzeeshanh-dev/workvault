import React from "react";
import Link from "next/link";
import type { DashboardStats } from "@/lib/api/types";
import { Badge } from "@/components/ui/feedback";

const KIND = { blocker: { label: "Blocker", tone: "danger" as const }, pending: { label: "Pending", tone: "warning" as const }, follow_up: { label: "Follow-up", tone: "secondary" as const } };

/** Open items extracted from the last 30 days of entries, each linked to its entry. */
export function FollowUpList({ items }: { items: DashboardStats["followUps"] }) {
  if (!items.length) return <p className="px-4 py-6 text-center text-xs text-foreground-subtle">No open items in the last 30 days.</p>;
  return (
    <ul className="divide-y divide-border">
      {items.map((f, i) => (
        <li key={i}>
          <Link href={`/progress/${f.entryId}`} className="flex items-start gap-2 px-4 py-2.5 text-xs transition hover:bg-surface-elevated/50">
            <Badge tone={KIND[f.kind].tone} className="shrink-0">
              {KIND[f.kind].label}
            </Badge>
            <span className="min-w-0 flex-1">
              <span className="text-foreground">{f.text}</span>
              <span className="block text-foreground-subtle">
                {f.projectName} · {f.workDate}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
