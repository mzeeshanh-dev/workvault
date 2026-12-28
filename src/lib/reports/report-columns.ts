/**
 * Columns a progress report can show. Each project chooses its own (asked when the project is
 * created, editable later); reports for one project use that choice, and "All projects"
 * reports use the defaults plus a Project column.
 */
export const REPORT_COLUMNS = [
  { key: "date", label: "Date", hint: "The day the work happened", locked: true },
  { key: "module", label: "Module", hint: "Which part of the project the work was for" },
  { key: "summary", label: "Work summary", hint: "A short AI summary of the day", locked: true },
  { key: "details", label: "Detailed description", hint: "Everything done, in full" },
  { key: "status", label: "Status of work items", hint: "Done / in progress / planned per item" },
  { key: "accomplishments", label: "Accomplishments", hint: "Completed outcomes" },
  { key: "issues", label: "Bugs & issues", hint: "Bugs fixed and problems investigated" },
  { key: "solutions", label: "Solutions applied", hint: "How problems were solved" },
  { key: "technologies", label: "Technologies", hint: "Tools, libraries and services used" },
  { key: "pending", label: "Pending & blockers", hint: "Next steps, follow-ups, blockers" },
  { key: "tags", label: "Tags", hint: "Your own tags" },
  { key: "original", label: "Original note", hint: "Exactly what you wrote" },
] as const;

/** Project-selectable columns, plus `project`, which only "All projects" reports add. */
export type ReportColumnKey = (typeof REPORT_COLUMNS)[number]["key"] | "project";

export const REPORT_COLUMN_KEYS = REPORT_COLUMNS.map((c) => c.key) as [(typeof REPORT_COLUMNS)[number]["key"], ...(typeof REPORT_COLUMNS)[number]["key"][]];

export const DEFAULT_REPORT_COLUMNS: ReportColumnKey[] = ["date", "module", "summary", "details", "pending"];

const LOCKED = REPORT_COLUMNS.filter((c) => "locked" in c && c.locked).map((c) => c.key) as ReportColumnKey[];

/** Valid, de-duplicated, in canonical order, always including the locked columns. */
export function normaliseReportColumns(columns: readonly string[] | undefined | null): ReportColumnKey[] {
  const wanted = new Set<string>([...(columns?.length ? columns : DEFAULT_REPORT_COLUMNS), ...LOCKED]);
  return REPORT_COLUMN_KEYS.filter((k) => wanted.has(k));
}

export function reportColumnLabel(key: ReportColumnKey): string {
  if (key === "project") return "Project";
  return REPORT_COLUMNS.find((c) => c.key === key)?.label ?? key;
}

/** Relative width of each column in PDF/DOCX tables (normalised to the page width). */
export const COLUMN_WEIGHT: Record<ReportColumnKey, number> = {
  date: 10,
  project: 11,
  module: 13,
  summary: 22,
  details: 32,
  status: 20,
  accomplishments: 17,
  issues: 17,
  solutions: 17,
  technologies: 11,
  pending: 17,
  tags: 9,
  original: 26,
};

export interface ReportRowData {
  entryId: string;
  date: string;
  project: string;
  /** The project module, or "" for general work. */
  module: string;
  summary: string;
  description: string;
  workItems: Array<{ text: string; status: string }>;
  accomplishments: string[];
  issues: string[];
  solutions: string[];
  technologies: string[];
  /** Modules and APIs the AI found mentioned in the note. */
  modules: string[];
  pending: string[];
  tags: string[];
  original: string;
  /** False when the AI summary is missing and the original note is shown instead. */
  aiEnriched: boolean;
}

export const WORK_STATUS_LABEL: Record<string, string> = {
  implemented: "Done",
  in_progress: "In progress",
  investigated: "Investigated",
  planned: "Planned",
  unresolved: "Unresolved",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatReportDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}

/**
 * The lines of one table cell. The detailed description also carries the lists that do not
 * have their own column, so choosing fewer columns never drops information.
 */
export function reportCellLines(row: ReportRowData, key: ReportColumnKey, columns: readonly ReportColumnKey[]): string[] {
  const bullets = (values: string[]) => values.map((v) => `• ${v}`);
  switch (key) {
    case "date":
      return [formatReportDay(row.date)];
    case "project":
      return [row.project];
    case "module":
      return [row.module || "General"];
    case "summary":
      return [row.summary];
    case "details": {
      const lines = [row.description];
      const extra = (col: ReportColumnKey, label: string, values: string[]) => {
        if (!columns.includes(col) && values.length) lines.push(`${label}: ${values.join("; ")}`);
      };
      extra("accomplishments", "Accomplishments", row.accomplishments);
      extra("issues", "Issues", row.issues);
      extra("solutions", "Solutions", row.solutions);
      if (row.modules.length) lines.push(`Modules/APIs: ${row.modules.join(", ")}`);
      extra("technologies", "Technologies", row.technologies);
      extra("pending", "Pending", row.pending);
      if (!row.aiEnriched) lines.push("(Original note — no AI summary)");
      return lines;
    }
    case "status":
      return row.workItems.length ? row.workItems.map((w) => `[${WORK_STATUS_LABEL[w.status] ?? w.status}] ${w.text}`) : ["—"];
    case "accomplishments":
      return row.accomplishments.length ? bullets(row.accomplishments) : ["—"];
    case "issues":
      return row.issues.length ? bullets(row.issues) : ["—"];
    case "solutions":
      return row.solutions.length ? bullets(row.solutions) : ["—"];
    case "technologies":
      return [row.technologies.join(", ") || "—"];
    case "pending":
      return row.pending.length ? bullets(row.pending) : ["—"];
    case "tags":
      return [row.tags.join(", ") || "—"];
    case "original":
      return [row.original];
  }
}

export const MAX_PROJECT_MODULES = 40;
