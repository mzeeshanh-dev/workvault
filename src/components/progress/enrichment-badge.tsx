import React from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2, MinusCircle } from "lucide-react";
import { Badge } from "@/components/ui/feedback";
import type { EnrichmentStatus } from "@/lib/api/types";

const META: Record<EnrichmentStatus, { label: string; tone: "success" | "warning" | "danger" | "neutral" | "secondary"; icon: React.ComponentType<{ className?: string }> }> = {
  completed: { label: "AI structured", tone: "success", icon: CheckCircle2 },
  pending: { label: "AI pending", tone: "secondary", icon: Clock },
  processing: { label: "AI processing", tone: "secondary", icon: Loader2 },
  failed: { label: "AI failed — note saved", tone: "danger", icon: AlertTriangle },
  skipped: { label: "Saved without AI", tone: "neutral", icon: MinusCircle },
};

/** Honest enrichment state: an entry is only shown as structured when the AI output was validated and saved. */
export function EnrichmentBadge({ status, stale }: { status: EnrichmentStatus; stale?: boolean }) {
  const meta = META[status];
  const Icon = meta.icon;
  return (
    <Badge tone={stale ? "warning" : meta.tone}>
      <Icon className={status === "processing" ? "h-3 w-3 animate-spin" : "h-3 w-3"} />
      {stale ? "AI summary outdated" : meta.label}
    </Badge>
  );
}
