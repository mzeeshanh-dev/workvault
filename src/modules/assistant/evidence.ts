import "server-only";
import mongoose from "mongoose";
import { logger } from "@/lib/logger";
import type { RecordsSearchService } from "@/modules/assistant/records-search.service";
import type { UnderstoodQuery } from "@/modules/assistant/query-understanding";

type Id = mongoose.Types.ObjectId;

/** Largest evidence block placed in the model's context. */
export const MAX_EVIDENCE_CHARS = 11_000;
const ENTRY_LIMIT = 25;

export interface SourceCoverage {
  source: string;
  /** `failed` is never treated as "there is nothing there". */
  status: "ok" | "failed";
  count: number;
}

export interface Evidence {
  records: Record<string, unknown>;
  coverage: SourceCoverage[];
  /** Progress entries, notes, files or passages found. */
  total: number;
}

type EntryRow = { ref: string; workDate: string };

/**
 * Retrieves, on the server, every source the question needs. The model receives the result
 * together with what was searched, so it does not depend on the model picking the right tool.
 */
export async function gatherEvidence(search: RecordsSearchService, query: UnderstoodQuery, projectId?: Id): Promise<Evidence> {
  const range = query.range ? { from: query.range.from, to: query.range.to } : {};
  const records: Record<string, unknown> = {};
  const coverage: SourceCoverage[] = [];
  let total = 0;

  const attempt = async <T>(source: string, run: () => Promise<T>, size: (value: T) => number): Promise<T | null> => {
    try {
      const value = await run();
      const count = size(value);
      coverage.push({ source, status: "ok", count });
      total += count;
      return value;
    } catch (err) {
      logger.error("Assistant retrieval failed", { source }, err);
      coverage.push({ source, status: "failed", count: 0 });
      return null;
    }
  };

  // Entries matching the subject come first; the period (or latest) listing fills in the rest.
  const entries = await attempt(
    "progress entries",
    async () => {
      const matched = query.topics.length
        ? (await search.searchActivity({ query: query.topics.join(" "), projectId, range, limit: 8, page: 1, strict: true })).results
        : [];
      const listed = await search.timeline({ projectId, range, limit: ENTRY_LIMIT, order: "desc" });
      const byRef = new Map<string, EntryRow>([...matched, ...listed.results].map((e) => [e.ref, e]));
      return { rows: Array.from(byRef.values()).sort((a, b) => a.workDate.localeCompare(b.workDate)), totalInRange: listed.totalInRange };
    },
    (v) => v.rows.length
  );
  if (entries) {
    records.progressEntries = entries.rows;
    records.totalEntriesInPeriod = entries.totalInRange;
  }

  if (query.range) {
    const other = await attempt("notes and files changed in the period", () => search.changesInRange({ projectId, range: query.range! }), (v) => v.length);
    if (other?.length) records.notesAndFilesChanged = other;
  }

  if (query.intent === "open_items" || query.intent === "decisions" || query.intent === "overview") {
    const projects = await attempt("project profiles", () => search.projectOverview(projectId), () => 0);
    if (projects) records.projects = projects.map(({ recentWork: _recentWork, ...p }) => p);
  }

  if (query.topics.length && !query.range) {
    const text = query.topics.join(" ");
    const knowledge = await attempt("uploaded documents", () => search.searchKnowledge({ query: text, projectId, limit: 6 }), (v) => v.returned);
    if (knowledge?.returned) records.documentKnowledge = { knowledge: knowledge.knowledge, passages: knowledge.passages };
    const documents = await attempt("notes and files", () => search.searchDocuments({ query: text, projectId, limit: 4 }), (v) => v.files.length + v.notes.length);
    if (documents) records.documents = documents;
  }

  return { records, coverage, total };
}

const compact = (_key: string, value: unknown) => (value === null || value === "" || (Array.isArray(value) && value.length === 0) ? undefined : value);

/** JSON for the model, without empty fields, dropping the oldest entries if it is too large. */
export function serializeEvidence(evidence: Evidence): string {
  const records = { ...evidence.records };
  const searched = evidence.coverage;
  let json = JSON.stringify({ searched, ...records }, compact);
  const entries = [...((records.progressEntries as EntryRow[] | undefined) ?? [])];
  while (json.length > MAX_EVIDENCE_CHARS && entries.length > 1) {
    entries.shift();
    json = JSON.stringify({ searched, ...records, progressEntries: entries, note: "Oldest entries left out to fit. Say the list is partial." }, compact);
  }
  return json.length > MAX_EVIDENCE_CHARS ? `${json.slice(0, MAX_EVIDENCE_CHARS)}…(truncated)` : json;
}
