import { z } from "zod";
import { WORK_ITEM_STATUSES, ENRICHMENT_STATUSES } from "@/infrastructure/database/models/ProgressEntry";
import { objectIdSchema, paginationSchema } from "@/lib/validation";
import { isValidTimeZone } from "@/lib/time/timezone";
import { firstPersonInsights } from "@/lib/text/first-person";

export const MAX_ENTRY_CHARS = 12_000;
export const MIN_ENTRY_CHARS = 3;

export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), "Invalid date");

const tagsSchema = z
  .array(z.string().trim().min(1).max(40))
  .max(15)
  .default([])
  .transform((tags) => Array.from(new Set(tags.map((t) => t.toLowerCase()))));

const moduleNameSchema = z
  .string()
  .trim()
  .max(80)
  .optional()
  .transform((v) => v || undefined);

export const createEntrySchema = z.object({
  projectId: objectIdSchema,
  originalInput: z
    .string()
    .trim()
    .min(MIN_ENTRY_CHARS, "Write what you worked on")
    .max(MAX_ENTRY_CHARS, `Entries are limited to ${MAX_ENTRY_CHARS} characters`),
  /** Defaults to today in the user's time zone. */
  workDate: isoDateSchema.optional(),
  tags: tagsSchema,
  /** Client-generated per submission (e.g. crypto.randomUUID()); a retry returns the same entry. */
  idempotencyKey: z.string().trim().min(8).max(100).regex(/^[A-Za-z0-9_-]+$/).optional(),
  /** Set false to save without AI enrichment. */
  enrich: z.boolean().default(true),
  /** The project module this work belongs to; must be one of the project's modules. */
  moduleName: moduleNameSchema,
  /**
   * When the author already has an entry for this project, module and day:
   * `merge` adds only the new details to it (default), `replace` replaces its text (the old
   * text is kept as a version), `separate` saves a second entry.
   */
  sameDay: z.enum(["merge", "replace", "separate"]).default("merge"),
});

export const sameDayLookupSchema = z.object({
  projectId: objectIdSchema,
  workDate: isoDateSchema,
  moduleName: moduleNameSchema,
});

export const updateEntrySchema = z
  .object({
    originalInput: z.string().trim().min(MIN_ENTRY_CHARS).max(MAX_ENTRY_CHARS).optional(),
    workDate: isoDateSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
    projectId: objectIdSchema.optional(),
    /** "" clears the module. */
    moduleName: z.string().trim().max(80).optional(),
    /** Optimistic concurrency: the revision the client last saw. */
    expectedRevision: z.number().int().min(1),
  })
  .refine((v) => v.originalInput !== undefined || v.workDate !== undefined || v.tags !== undefined || v.projectId !== undefined || v.moduleName !== undefined, {
    message: "Nothing to update",
  });

export const listEntriesSchema = paginationSchema.extend({
  projectId: objectIdSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  q: z.string().trim().max(200).optional(),
  enrichment: z.enum(ENRICHMENT_STATUSES as [string, ...string[]]).optional(),
  tag: z.string().trim().max(40).optional(),
  moduleName: z.string().trim().max(80).optional(),
});

export const timeZoneSchema = z.string().refine(isValidTimeZone, "Unknown time zone");

const item = z.string().trim().min(1).max(400);

/** Common model spellings of the work-item statuses. */
const STATUS_SYNONYMS: Record<string, string> = {
  done: "implemented",
  completed: "implemented",
  complete: "implemented",
  finished: "implemented",
  fixed: "implemented",
  ongoing: "in_progress",
  wip: "in_progress",
  inprogress: "in_progress",
  started: "in_progress",
  investigating: "investigated",
  researched: "investigated",
  todo: "planned",
  next: "planned",
  pending: "planned",
  blocked: "unresolved",
  open: "unresolved",
};

/** Models sometimes send list entries as `{ "text": "..." }` objects instead of strings. */
function listItemText(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["text", "name", "title", "value", "description"]) if (typeof o[k] === "string") return o[k] as string;
  }
  return null;
}

/**
 * Fills an empty summary from the model's own description or work items (never from
 * anything the model did not write). Output with none of these is still rejected.
 */
function withSummary(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const o = raw as Record<string, unknown>;
  const nested = o.insights ?? o.result ?? o.data;
  if ((typeof o.summary !== "string" || !o.summary.trim()) && nested && typeof nested === "object" && !Array.isArray(nested)) return withSummary(nested);
  if (typeof o.summary === "string" && o.summary.trim()) return { ...o, summary: o.summary.trim().slice(0, 600) };
  const description = typeof o.description === "string" ? o.description.trim() : "";
  if (description) {
    const sentences = description.match(/[^.!?]+[.!?]+/g) ?? [description];
    return { ...o, summary: sentences.slice(0, 2).map((t) => t.trim()).join(" ").slice(0, 600) };
  }
  const items = Array.isArray(o.workItems) ? o.workItems.map(listItemText).filter((t): t is string => !!t?.trim()) : [];
  if (items.length) return { ...o, summary: `Worked on: ${items.slice(0, 5).join("; ")}.`.slice(0, 600) };
  return o;
}
/** Lists from the model are bounded and tolerant: an invalid list becomes empty instead of failing the entry. */
const list = (max = 15) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((values) =>
      values
        .map(listItemText)
        .filter((v): v is string => v !== null)
        .map((v) => v.trim())
        .filter((v) => v.length > 0 && v.length <= 400)
    )
    .pipe(z.array(item).max(max).catch([]))
    .default([]);

/**
 * The only shape accepted from the enrichment model. A missing summary makes the output
 * unusable (the entry is marked failed rather than saved with invented content).
 */
export const insightsSchema = z.preprocess(withSummary, z.object({
  summary: z.string().trim().min(1).max(600),
  description: z.string().trim().max(4000).catch("").default(""),
  workItems: z
    .array(z.unknown())
    .catch([])
    .transform((rows) =>
      rows.flatMap((r) => {
        const row = r && typeof r === "object" ? { ...(r as Record<string, unknown>) } : typeof r === "string" ? { text: r, status: "in_progress" } : r;
        if (row && typeof row === "object") {
          const status = String((row as Record<string, unknown>).status ?? "").toLowerCase().replace(/[\s-]+/g, "_");
          (row as Record<string, unknown>).status = STATUS_SYNONYMS[status] ?? status;
        }
        const parsed = z.object({ text: item, status: z.enum(WORK_ITEM_STATUSES as [string, ...string[]]) }).safeParse(row);
        return parsed.success ? [parsed.data as { text: string; status: (typeof WORK_ITEM_STATUSES)[number] }] : [];
      }).slice(0, 25)
    )
    .default([]),
  accomplishments: list(),
  featuresImplemented: list(),
  bugsFixed: list(),
  problemsInvestigated: list(),
  solutionsApplied: list(),
  modulesAffected: list(20),
  apisAffected: list(20),
  technologies: list(20),
  databaseChanges: list(),
  decisions: list(),
  blockers: list(),
  pendingWork: list(),
  followUps: list(),
  keywords: list(25),
})).transform(firstPersonInsights);

export type CreateEntryInput = z.infer<typeof createEntrySchema>;
export type UpdateEntryInput = z.infer<typeof updateEntrySchema>;
export type SameDayLookupInput = z.infer<typeof sameDayLookupSchema>;
export type ListEntriesInput = z.infer<typeof listEntriesSchema>;
export type InsightsOutput = z.infer<typeof insightsSchema>;
