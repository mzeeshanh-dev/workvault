import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { KNOWLEDGE_TYPES, KnowledgeType } from "@/infrastructure/database/models/KnowledgeItem";
import type { ToolCall, ToolDefinition } from "@/modules/groq/groq-client";
import { RecordsSearchService, RetrievalScope } from "@/modules/assistant/records-search.service";

type Id = mongoose.Types.ObjectId;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = z.string().regex(DATE, "Use YYYY-MM-DD").optional();
/** Project name or id; resolved against the conversation's scope on the server. */
const project = z.string().trim().max(120).optional();

const schemas = {
  search_project_activity: z.object({
    query: z.string().trim().max(200).optional(),
    project,
    date_from: date,
    date_to: date,
    limit: z.coerce.number().int().min(1).max(10).default(8),
    page: z.coerce.number().int().min(1).max(20).default(1),
  }),
  get_project_activity_timeline: z.object({
    project,
    date_from: date,
    date_to: date,
    order: z.enum(["asc", "desc"]).default("asc"),
    limit: z.coerce.number().int().min(1).max(25).default(20),
  }),
  search_project_knowledge: z.object({
    query: z.string().trim().min(2).max(200),
    project,
    types: z.array(z.enum(KNOWLEDGE_TYPES as [KnowledgeType, ...KnowledgeType[]])).max(6).optional(),
    limit: z.coerce.number().int().min(1).max(10).default(8),
  }),
  search_project_documents: z.object({
    query: z.string().trim().max(200).optional(),
    project,
    limit: z.coerce.number().int().min(1).max(10).default(8),
  }),
  get_project_summary: z.object({ project }),
} as const;

export type ToolName = keyof typeof schemas;
export const TOOL_NAMES = Object.keys(schemas) as ToolName[];

const projectParam = { type: "string", description: "Project name exactly as listed in the scope. Omit to use every project in scope." };
const dateParam = (what: string) => ({ type: "string", description: `${what} (YYYY-MM-DD), inclusive.` });

/** JSON-schema definitions offered to the model. Only these tools exist. */
export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "search_project_activity",
      description:
        "Full-text search over the developer's daily progress entries (original notes and AI summaries). Use for questions about what was worked on, implemented, fixed or investigated. Combine with dates when the question names a period.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords: module, feature, bug, API, technology names. Try synonyms in a second call if nothing is found." },
          project: projectParam,
          date_from: dateParam("Earliest work date"),
          date_to: dateParam("Latest work date"),
          limit: { type: "integer", minimum: 1, maximum: 10 },
          page: { type: "integer", minimum: 1 },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project_activity_timeline",
      description: "Chronological list of daily progress entries in a period (e.g. 'what did I do last week', 'between Dec 1 and Dec 15', 'on 12 March'). For one day set date_from = date_to.",
      parameters: {
        type: "object",
        properties: {
          project: projectParam,
          date_from: dateParam("Start date"),
          date_to: dateParam("End date"),
          order: { type: "string", enum: ["asc", "desc"] },
          limit: { type: "integer", minimum: 1, maximum: 25 },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_project_knowledge",
      description:
        "Search knowledge extracted from uploaded project documents (PDF, Word, Excel, CSV, Markdown): implemented features, APIs, database schemas, architecture decisions, bugs, plans. Each item says whether the document claims it was done or only planned.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Technical keywords to search for." },
          project: projectParam,
          types: { type: "array", items: { type: "string", enum: KNOWLEDGE_TYPES } },
          limit: { type: "integer", minimum: 1, maximum: 10 },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_project_documents",
      description: "Find uploaded files (name, upload date, processing status) and project notes written in WorkVault, e.g. 'find the document about the authentication architecture'.",
      parameters: { type: "object", properties: { query: { type: "string" }, project: projectParam, limit: { type: "integer", minimum: 1, maximum: 10 } } },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project_summary",
      description: "Project profile plus facts aggregated from saved entries: number of entries, first/last work date, technologies and modules mentioned, recent work, open items (pending work, blockers, unresolved problems).",
      parameters: { type: "object", properties: { project: projectParam } },
    },
  },
];

export interface ToolExecution {
  name: string;
  ok: boolean;
  output: unknown;
}

/** Most characters of one tool result sent back to the model. */
export const MAX_TOOL_OUTPUT_CHARS = 7000;

/**
 * Executes tool calls requested by the model. The model only proposes arguments: they are
 * validated with Zod, the project is resolved against the server-side scope (never widened),
 * dates are checked, and results are bounded. Unknown tools and invalid arguments return an
 * error result to the model instead of throwing.
 */
export class AssistantToolbox {
  constructor(private readonly scope: RetrievalScope, private readonly search: RecordsSearchService) {}

  /** Resolves a project name/id to a project in scope; `undefined` means the whole scope. */
  resolveProject(value?: string): { id?: Id; error?: string } {
    if (!value) return {};
    const v = value.trim().toLowerCase();
    const byId = this.scope.projects.find((p) => p.id.toString() === v);
    if (byId) return { id: byId.id };
    const exact = this.scope.projects.filter((p) => p.name.toLowerCase() === v);
    if (exact.length === 1) return { id: exact[0].id };
    const partial = this.scope.projects.filter((p) => p.name.toLowerCase().includes(v) || v.includes(p.name.toLowerCase()));
    if (partial.length === 1) return { id: partial[0].id };
    const names = this.scope.projects.map((p) => p.name).join(", ");
    return { error: partial.length > 1 ? `"${value}" matches several projects (${partial.map((p) => p.name).join(", ")}). Use the exact name.` : `No project named "${value}" in scope. Projects in scope: ${names}.` };
  }

  private range(from?: string, to?: string): { from?: string; to?: string; error?: string } {
    if (from && to && from > to) return { error: "date_from must be on or before date_to" };
    return { from, to };
  }

  async execute(call: ToolCall): Promise<ToolExecution> {
    const name = call.function?.name as ToolName;
    if (!(name in schemas)) return { name: String(call.function?.name), ok: false, output: { error: `Unknown tool. Available tools: ${TOOL_NAMES.join(", ")}.` } };

    let raw: unknown;
    try {
      raw = call.function.arguments ? JSON.parse(call.function.arguments) : {};
    } catch {
      return { name, ok: false, output: { error: "Arguments must be a JSON object." } };
    }
    const parsed = schemas[name].safeParse(raw ?? {});
    if (!parsed.success) {
      return { name, ok: false, output: { error: `Invalid arguments: ${parsed.error.issues.map((i) => `${i.path.join(".") || "args"}: ${i.message}`).join("; ")}` } };
    }

    const args = parsed.data as Record<string, unknown>;
    const resolved = this.resolveProject(args.project as string | undefined);
    if (resolved.error) return { name, ok: false, output: { error: resolved.error } };
    const range = this.range(args.date_from as string | undefined, args.date_to as string | undefined);
    if (range.error) return { name, ok: false, output: { error: range.error } };

    switch (name) {
      case "search_project_activity": {
        const a = parsed.data as z.infer<(typeof schemas)["search_project_activity"]>;
        return { name, ok: true, output: await this.search.searchActivity({ query: a.query, projectId: resolved.id, range, limit: a.limit, page: a.page }) };
      }
      case "get_project_activity_timeline": {
        const a = parsed.data as z.infer<(typeof schemas)["get_project_activity_timeline"]>;
        return { name, ok: true, output: await this.search.timeline({ projectId: resolved.id, range, limit: a.limit, order: a.order }) };
      }
      case "search_project_knowledge": {
        const a = parsed.data as z.infer<(typeof schemas)["search_project_knowledge"]>;
        return { name, ok: true, output: await this.search.searchKnowledge({ query: a.query, projectId: resolved.id, types: a.types, limit: a.limit }) };
      }
      case "search_project_documents": {
        const a = parsed.data as z.infer<(typeof schemas)["search_project_documents"]>;
        return { name, ok: true, output: await this.search.searchDocuments({ query: a.query, projectId: resolved.id, limit: a.limit }) };
      }
      case "get_project_summary":
        return { name, ok: true, output: { projects: await this.search.projectOverview(resolved.id) } };
    }
  }
}

/** Serializes a tool result for the model, bounded in size. */
export function serializeToolOutput(execution: ToolExecution): string {
  const json = JSON.stringify(execution.output);
  return json.length > MAX_TOOL_OUTPUT_CHARS ? `${json.slice(0, MAX_TOOL_OUTPUT_CHARS)}…(truncated; narrow the search)` : json;
}
