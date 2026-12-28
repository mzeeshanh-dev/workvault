import React from "react";
import { Badge } from "@/components/ui/feedback";
import type { FileItem, IngestionStatus } from "@/lib/api/types";

const META: Record<IngestionStatus, { label: string; tone: "success" | "secondary" | "neutral" | "warning" | "danger" }> = {
  completed: { label: "Indexed", tone: "success" },
  queued: { label: "Queued", tone: "secondary" },
  processing: { label: "Processing…", tone: "secondary" },
  no_text: { label: "No readable text", tone: "warning" },
  duplicate: { label: "Duplicate", tone: "warning" },
  not_applicable: { label: "Stored only", tone: "neutral" },
  failed: { label: "Processing failed", tone: "danger" },
};

/** What the assistant can use from a file: indexed text, AI knowledge, or nothing (and why). */
export function IngestionBadge({ ingestion }: { ingestion: FileItem["ingestion"] }) {
  const meta = META[ingestion.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge tone={meta.tone}>{meta.label}</Badge>
      {ingestion.status === "completed" && (
        <Badge tone={ingestion.knowledgeStatus === "completed" ? "primary" : ingestion.knowledgeStatus === "failed" ? "danger" : "neutral"}>
          {ingestion.knowledgeStatus === "completed"
            ? `${ingestion.knowledgeCount ?? 0} knowledge items`
            : ingestion.knowledgeStatus === "failed"
              ? "AI knowledge failed"
              : "Text only (no AI key)"}
        </Badge>
      )}
      {ingestion.truncated && <Badge tone="warning">Partly indexed</Badge>}
    </span>
  );
}
