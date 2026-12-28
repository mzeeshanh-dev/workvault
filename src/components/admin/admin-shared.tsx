"use client";

import React from "react";
import { Segmented } from "@/components/ui/choice";
import { Card } from "@/components/ui/layout";

export const RANGE_OPTIONS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
];

export function RangePicker({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return <Segmented aria-label="Time range" value={String(days)} onChange={(v) => onChange(Number(v))} options={RANGE_OPTIONS} />;
}

export function ChartCard({ title, subtitle, children, action }: { title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <Card className="min-w-0 space-y-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {subtitle && <p className="text-xs text-foreground-subtle">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** Human labels for audit actions (falls back to Title Case). */
export function actionLabel(action: string): string {
  const known: Record<string, string> = {
    USER_REGISTERED: "Signed up",
    USER_LOGGED_IN: "Signed in",
    USER_LOGIN_FAILED: "Failed sign-in",
    USER_LOCKED_OUT: "Locked out",
    USER_SUSPENDED: "Suspended",
    USER_REACTIVATED: "Reactivated",
    USER_PROMOTED: "Made Super Admin",
    USER_DEMOTED: "Removed Super Admin",
    USER_SESSIONS_REVOKED: "Signed out everywhere",
    PROGRESS_ENTRY_CREATED: "Added progress",
    PROGRESS_ENTRY_MERGED: "Merged progress",
    PROGRESS_ENTRY_REPLACED: "Replaced progress",
    PROGRESS_ENTRY_DELETED: "Deleted progress",
  };
  return known[action] ?? action.toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function actionTone(action: string): "danger" | "warning" | "success" | "neutral" | "primary" {
  if (/FAILED|LOCKED|SUSPENDED|DELETED|REVOKED|DEMOTED/.test(action)) return /FAILED|LOCKED/.test(action) ? "warning" : "danger";
  if (/REGISTERED|PROMOTED|REACTIVATED/.test(action)) return "success";
  if (/LOGGED_IN/.test(action)) return "primary";
  return "neutral";
}
