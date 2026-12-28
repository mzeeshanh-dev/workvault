import mongoose, { Schema, Document, Model } from "mongoose";

/**
 * Lifecycle of the AI enrichment of an entry. The original input is saved before enrichment
 * starts, so an entry is never lost because Groq was unavailable.
 *
 * - `pending`:    saved, enrichment not attempted yet (or queued for retry)
 * - `processing`: an enrichment attempt holds the lease
 * - `completed`:  structured fields below were produced by the AI and validated
 * - `failed`:     the last attempt failed; `enrichment.error` explains why; can be retried
 * - `skipped`:    the user chose not to enrich (no Groq key, or explicitly disabled)
 */
export type EnrichmentStatus = "pending" | "processing" | "completed" | "failed" | "skipped";

/** How far a piece of work got, as stated by the user. Never upgraded by the AI. */
export type WorkItemStatus = "implemented" | "in_progress" | "investigated" | "planned" | "unresolved";

export const WORK_ITEM_STATUSES: WorkItemStatus[] = ["implemented", "in_progress", "investigated", "planned", "unresolved"];
export const ENRICHMENT_STATUSES: EnrichmentStatus[] = ["pending", "processing", "completed", "failed", "skipped"];

export interface IWorkItem {
  text: string;
  status: WorkItemStatus;
}

/** Structured information extracted from the original input by the AI. */
export interface IProgressInsights {
  summary: string;
  description: string;
  workItems: IWorkItem[];
  accomplishments: string[];
  featuresImplemented: string[];
  bugsFixed: string[];
  problemsInvestigated: string[];
  solutionsApplied: string[];
  modulesAffected: string[];
  apisAffected: string[];
  technologies: string[];
  databaseChanges: string[];
  decisions: string[];
  blockers: string[];
  pendingWork: string[];
  followUps: string[];
  keywords: string[];
}

export interface IEnrichmentState {
  status: EnrichmentStatus;
  attempts: number;
  model?: string;
  error?: string;
  errorCode?: string;
  leaseUntil?: Date;
  lastAttemptAt?: Date;
  completedAt?: Date;
  /** The revision of `originalInput` the current insights were generated from. */
  sourceRevision?: number;
}

export interface IProgressEntry extends Document {
  _id: mongoose.Types.ObjectId;
  workspaceId: mongoose.Types.ObjectId;
  projectId: mongoose.Types.ObjectId;
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  /** Exactly what the user typed. Never overwritten by AI output. */
  originalInput: string;
  /** Calendar date of the work (`YYYY-MM-DD`) in the author's time zone. */
  workDate: string;
  /** IANA time zone used to interpret `workDate`. */
  timezone: string;
  /** UTC instant the work was recorded as happening (defaults to the save time). */
  occurredAt: Date;
  tags: string[];
  /** The project module this work belongs to (one of the project's `modules[].name`); empty for general work. */
  moduleName?: string;
  /** Client-generated key: retries of the same submission return the same entry. */
  idempotencyKey?: string;
  insights?: IProgressInsights;
  enrichment: IEnrichmentState;
  /** Incremented on every edit of the user's content; used for optimistic concurrency. */
  revision: number;
  /** Derived on save from the original input, tags and insights; backs the text index. */
  searchText: string;
  createdAt: Date;
  updatedAt: Date;
}

const stringList = { type: [String], default: [] };

const InsightsSchema = new Schema<IProgressInsights>(
  {
    summary: { type: String, default: "" },
    description: { type: String, default: "" },
    workItems: {
      type: [
        new Schema<IWorkItem>(
          { text: { type: String, required: true }, status: { type: String, enum: WORK_ITEM_STATUSES, required: true } },
          { _id: false }
        ),
      ],
      default: [],
    },
    accomplishments: stringList,
    featuresImplemented: stringList,
    bugsFixed: stringList,
    problemsInvestigated: stringList,
    solutionsApplied: stringList,
    modulesAffected: stringList,
    apisAffected: stringList,
    technologies: stringList,
    databaseChanges: stringList,
    decisions: stringList,
    blockers: stringList,
    pendingWork: stringList,
    followUps: stringList,
    keywords: stringList,
  },
  { _id: false }
);

const EnrichmentSchema = new Schema<IEnrichmentState>(
  {
    status: { type: String, enum: ENRICHMENT_STATUSES, default: "pending" },
    attempts: { type: Number, default: 0 },
    model: String,
    error: String,
    errorCode: String,
    leaseUntil: Date,
    lastAttemptAt: Date,
    completedAt: Date,
    sourceRevision: Number,
  },
  { _id: false }
);

const ProgressEntrySchema = new Schema<IProgressEntry>(
  {
    workspaceId: { type: Schema.Types.ObjectId, ref: "Workspace", required: true },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    originalInput: { type: String, required: true, maxlength: 20_000 },
    workDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    timezone: { type: String, required: true, default: "UTC" },
    occurredAt: { type: Date, required: true },
    tags: { type: [String], default: [] },
    moduleName: { type: String, trim: true, maxlength: 80 },
    idempotencyKey: { type: String },
    insights: { type: InsightsSchema },
    enrichment: { type: EnrichmentSchema, default: () => ({ status: "pending", attempts: 0 }) },
    revision: { type: Number, default: 1 },
    searchText: { type: String, default: "" },
  },
  { timestamps: true }
);

// Timeline and report queries.
ProgressEntrySchema.index({ workspaceId: 1, projectId: 1, workDate: -1, createdAt: -1 });
ProgressEntrySchema.index({ workspaceId: 1, workDate: -1, createdAt: -1 });
// Same-day lookup (one entry per author, project, module and day is merged into).
ProgressEntrySchema.index({ workspaceId: 1, createdBy: 1, projectId: 1, workDate: 1, moduleName: 1 });
// Retry sweeps for unfinished enrichment.
ProgressEntrySchema.index({ "enrichment.status": 1, "enrichment.leaseUntil": 1 });
// Retried submissions resolve to the same entry.
ProgressEntrySchema.index(
  { createdBy: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);
// English stemming ("credentials" matches "credential"); Roman Urdu words are indexed as-is.
ProgressEntrySchema.index({ searchText: "text" }, { name: "progress_entry_text" });

/** Builds the text that backs full-text search from every user- and AI-provided field. */
export function buildProgressSearchText(entry: Pick<IProgressEntry, "originalInput" | "tags" | "insights"> & { moduleName?: string }): string {
  const i = entry.insights;
  const parts: string[] = [entry.originalInput, ...(entry.tags ?? []), entry.moduleName ?? ""];
  if (i) {
    parts.push(i.summary, i.description, ...i.workItems.map((w) => w.text));
    for (const list of [
      i.accomplishments,
      i.featuresImplemented,
      i.bugsFixed,
      i.problemsInvestigated,
      i.solutionsApplied,
      i.modulesAffected,
      i.apisAffected,
      i.technologies,
      i.databaseChanges,
      i.decisions,
      i.blockers,
      i.pendingWork,
      i.followUps,
      i.keywords,
    ]) {
      parts.push(...(list ?? []));
    }
  }
  return parts.filter(Boolean).join(" \n ");
}

ProgressEntrySchema.pre("save", function () {
  this.searchText = buildProgressSearchText(this);
});

export const ProgressEntry: Model<IProgressEntry> =
  mongoose.models.ProgressEntry || mongoose.model<IProgressEntry>("ProgressEntry", ProgressEntrySchema);
