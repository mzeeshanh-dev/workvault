import type { DocumentStatus, ProjectStatus } from "@/lib/api/types";

export const DOCUMENT_TYPE_OPTIONS = [
  { value: "general", label: "General" },
  { value: "overview", label: "Project overview" },
  { value: "architecture", label: "Architecture" },
  { value: "decision", label: "Technical decision" },
  { value: "meeting", label: "Meeting notes" },
  { value: "research", label: "Research" },
  { value: "progress", label: "Progress report" },
] as const;

export function documentTypeLabel(type?: string): string {
  return DOCUMENT_TYPE_OPTIONS.find((t) => t.value === type)?.label ?? (type ? type : "General");
}

export const DOCUMENT_STATUS_TONE: Record<DocumentStatus, "neutral" | "success" | "danger"> = {
  draft: "neutral",
  published: "success",
  archived: "danger",
};

export const PROJECT_STATUS_OPTIONS: Array<{ value: ProjectStatus; label: string }> = [
  { value: "planning", label: "Planning" },
  { value: "active", label: "Active" },
  { value: "on_hold", label: "On hold" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
];

export const PROJECT_STATUS_TONE: Record<ProjectStatus, "neutral" | "success" | "warning" | "secondary" | "danger"> = {
  planning: "warning",
  active: "success",
  on_hold: "neutral",
  completed: "secondary",
  archived: "danger",
};

export function projectStatusLabel(status: ProjectStatus): string {
  return PROJECT_STATUS_OPTIONS.find((s) => s.value === status)?.label ?? status;
}
