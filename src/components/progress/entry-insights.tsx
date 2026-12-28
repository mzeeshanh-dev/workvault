import React from "react";
import { Badge } from "@/components/ui/feedback";
import type { ProgressInsights, WorkItemStatus } from "@/lib/api/types";

export const WORK_ITEM_LABEL: Record<WorkItemStatus, { label: string; tone: "success" | "secondary" | "neutral" | "warning" | "danger" }> = {
  implemented: { label: "Implemented", tone: "success" },
  in_progress: { label: "In progress", tone: "secondary" },
  investigated: { label: "Investigated", tone: "neutral" },
  planned: { label: "Planned", tone: "warning" },
  unresolved: { label: "Unresolved", tone: "danger" },
};

const SECTIONS: Array<{ key: keyof ProgressInsights; label: string }> = [
  { key: "accomplishments", label: "Accomplishments" },
  { key: "featuresImplemented", label: "Features implemented" },
  { key: "bugsFixed", label: "Bugs fixed" },
  { key: "problemsInvestigated", label: "Problems investigated" },
  { key: "solutionsApplied", label: "Solutions applied" },
  { key: "databaseChanges", label: "Database changes" },
  { key: "decisions", label: "Decisions" },
  { key: "blockers", label: "Blockers" },
  { key: "pendingWork", label: "Pending work" },
  { key: "followUps", label: "Follow-ups" },
];

const CHIPS: Array<{ key: keyof ProgressInsights; label: string }> = [
  { key: "modulesAffected", label: "Modules" },
  { key: "apisAffected", label: "APIs / services" },
  { key: "technologies", label: "Technologies" },
];

/** The AI-structured view of an entry. Each status is what the note said — never upgraded. */
export function EntryInsights({ insights }: { insights: ProgressInsights }) {
  return (
    <div className="space-y-4 text-sm">
      {insights.description && <p className="leading-relaxed text-foreground-muted">{insights.description}</p>}

      {insights.workItems.length > 0 && (
        <div>
          <h4 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-foreground-subtle">Work items</h4>
          <ul className="space-y-1.5">
            {insights.workItems.map((w, i) => (
              <li key={i} className="flex items-start gap-2">
                <Badge tone={WORK_ITEM_LABEL[w.status].tone} className="mt-0.5 shrink-0">
                  {WORK_ITEM_LABEL[w.status].label}
                </Badge>
                <span>{w.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {SECTIONS.map(({ key, label }) => {
          const values = insights[key] as string[];
          if (!values?.length) return null;
          return (
            <div key={key}>
              <h4 className="mb-1 text-xs font-medium uppercase tracking-wide text-foreground-subtle">{label}</h4>
              <ul className="list-disc space-y-0.5 pl-4 text-foreground-muted">
                {values.map((v, i) => (
                  <li key={i}>{v}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {CHIPS.some(({ key }) => (insights[key] as string[])?.length) && (
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {CHIPS.map(({ key, label }) => {
            const values = insights[key] as string[];
            if (!values?.length) return null;
            return (
              <div key={key} className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-foreground-subtle">{label}:</span>
                {values.map((v) => (
                  <Badge key={v}>{v}</Badge>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
