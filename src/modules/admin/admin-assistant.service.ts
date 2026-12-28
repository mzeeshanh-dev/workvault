import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { User } from "@/infrastructure/database/models/User";
import { AppError } from "@/lib/errors";
import { containsRegex } from "@/lib/validation";
import type { ChatMessage, ToolDefinition } from "@/modules/groq/groq-client";
import { GroqGateway, groqGateway } from "@/modules/groq/groq-gateway.service";
import { AdminAnalyticsService, adminAnalyticsService } from "@/modules/admin/admin-analytics.service";

type Id = mongoose.Types.ObjectId;

export const MAX_ADMIN_TOOL_ROUNDS = 4;
const MAX_TOOL_OUTPUT_CHARS = 6000;

export const adminAskSchema = z.object({
  question: z.string().trim().min(2).max(1000),
  /** Earlier turns of this chat (kept client-side), newest last. */
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(4000) }))
    .max(12)
    .default([]),
});

export type AdminAskInput = z.infer<typeof adminAskSchema>;

const days = { type: "integer", minimum: 1, maximum: 365, description: "How many days back (default 30)" };

export const ADMIN_TOOLS: ToolDefinition[] = [
  {
    type: "function",
    function: {
      name: "platform_overview",
      description: "Totals and daily series: users, sign-ups, active users, projects, progress entries, files, storage, AI calls/tokens/failures, page views, visitors, errors in the last 24h.",
      parameters: { type: "object", properties: { days }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "find_users",
      description: "Search accounts by name or email (or list the newest when query is empty). Returns id, role, status, last login, sign-up date, entry and project counts.",
      parameters: { type: "object", properties: { query: { type: "string" }, status: { type: "string", enum: ["active", "suspended"] } }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "user_detail",
      description: "One account in detail by id or exact email: workspaces, counts, Groq key health, 30-day AI usage, active sessions, recent activity.",
      parameters: { type: "object", properties: { userIdOrEmail: { type: "string" } }, required: ["userIdOrEmail"], additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "recent_activity",
      description: "The audit trail, newest first. Filter by action (e.g. USER_LOGGED_IN, USER_LOGIN_FAILED, USER_REGISTERED, PROGRESS_ENTRY_CREATED) or user id.",
      parameters: { type: "object", properties: { action: { type: "string" }, userId: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "traffic",
      description: "Page views and visitors per day, top pages, referrers, devices, browsers and countries.",
      parameters: { type: "object", properties: { days }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "ai_usage",
      description: "Groq usage across all users: calls/tokens/failures per day, by purpose, model and outcome, top users by tokens, average latency.",
      parameters: { type: "object", properties: { days }, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "error_logs",
      description: "Recent server warnings and errors (message, path, error code).",
      parameters: { type: "object", properties: { level: { type: "string", enum: ["warn", "error"] }, query: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false },
    },
  },
];

const ADMIN_PROMPT = `You are the operations assistant inside WorkVault's Super Admin panel.
You answer questions about the platform: users, sign-ups, activity, traffic, AI usage and errors.
- Use the tools to get facts. Never guess numbers, names, emails or dates; if a tool did not return it, say you do not know.
- You only see metadata (counts, dates, actions). You cannot read users' progress notes, documents or API keys, and must not claim to.
- Be brief and to the point: answer in one or two sentences first, then at most 5 short "- " bullets with the supporting numbers. Under about 100 words unless asked for detail. No preamble, no restating the question, no closing offers, no tables or headings. Use the admin's time zone when it matters.
- When something looks wrong (error spikes, repeated failed logins, many AI failures), point it out and suggest a concrete next step in the panel.`;

/**
 * The Super Admin's AI assistant. Calls Groq with the admin's own keys and answers only from
 * read-only analytics tools (no user content). Not stored server-side.
 */
export class AdminAssistantService {
  constructor(
    private readonly groq: GroqGateway = groqGateway,
    private readonly analytics: AdminAnalyticsService = adminAnalyticsService
  ) {}

  async ask(adminId: Id, timeZone: string, input: AdminAskInput): Promise<{ answer: string; toolsUsed: string[] }> {
    const messages: ChatMessage[] = [
      { role: "system", content: `${ADMIN_PROMPT}\nToday is ${new Date().toISOString().slice(0, 10)}; the admin's time zone is ${timeZone}.` },
      ...input.history.map((h) => ({ role: h.role, content: h.content }) as ChatMessage),
      { role: "user", content: input.question },
    ];
    const toolsUsed: string[] = [];

    for (let round = 0; round <= MAX_ADMIN_TOOL_ROUNDS; round++) {
      const last = round === MAX_ADMIN_TOOL_ROUNDS;
      const result = await this.groq.generate(adminId, {
        purpose: "admin:assistant",
        messages,
        maxTokens: 1200,
        temperature: 0.2,
        ...(last ? {} : { tools: ADMIN_TOOLS, toolChoice: "auto" as const }),
      });
      if (result.toolCalls.length === 0 || last) {
        const answer = result.content.trim();
        if (!answer) throw new AppError("The AI returned an empty answer. Try rephrasing the question.", 502, "AI_EMPTY_ANSWER");
        return { answer, toolsUsed };
      }
      messages.push({ role: "assistant", content: result.content || null, tool_calls: result.toolCalls });
      for (const call of result.toolCalls.slice(0, 6)) {
        toolsUsed.push(call.function.name);
        const output = await this.run(call.function.name, call.function.arguments, timeZone).catch((err: unknown) => ({ error: err instanceof Error ? err.message : "Tool failed" }));
        messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(output).slice(0, MAX_TOOL_OUTPUT_CHARS) });
      }
    }
    throw new AppError("The assistant could not finish the answer.", 502, "AI_NO_ANSWER");
  }

  /** Executes one tool with validated arguments. Every tool is read-only. */
  async run(name: string, rawArgs: string, timeZone: string): Promise<unknown> {
    let args: Record<string, unknown> = {};
    try {
      args = rawArgs ? (JSON.parse(rawArgs) as Record<string, unknown>) : {};
    } catch {
      return { error: "Arguments were not valid JSON" };
    }
    const num = (v: unknown, fallback: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(Math.max(Math.trunc(v), 1), max) : fallback);
    const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);

    switch (name) {
      case "platform_overview": {
        const o = await this.analytics.overview(timeZone, num(args.days, 30, 365));
        return { ...o, series: compactSeries(o.series) };
      }
      case "find_users": {
        const q = str(args.query);
        const status = args.status === "active" || args.status === "suspended" ? args.status : undefined;
        const filter: Record<string, unknown> = {};
        if (q) filter.$or = [{ email: containsRegex(q) }, { name: containsRegex(q) }];
        if (status) filter.status = status;
        const users = await User.find(filter).select("name email systemRole status lastLoginAt createdAt").sort({ createdAt: -1 }).limit(20).lean();
        return users.map((u) => ({ id: u._id.toString(), name: u.name, email: u.email, role: u.systemRole, status: u.status, lastLoginAt: u.lastLoginAt ?? null, signedUp: u.createdAt }));
      }
      case "user_detail": {
        const key = str(args.userIdOrEmail) ?? "";
        const user = mongoose.Types.ObjectId.isValid(key) ? await User.findById(key).select("_id").lean() : await User.findOne({ email: key.toLowerCase().trim() }).select("_id").lean();
        if (!user) return { error: "No such user" };
        const d = await this.analytics.userDetail(user._id, timeZone);
        return { ...d, entrySeries: d.entrySeries.filter((p) => p.value > 0) };
      }
      case "recent_activity": {
        const a = await this.analytics.activity({ action: str(args.action), userId: str(args.userId), limit: num(args.limit, 25, 50) });
        return { events: a.data, total: a.pagination.total };
      }
      case "traffic": {
        const t = await this.analytics.traffic(timeZone, num(args.days, 30, 365));
        return { ...t, series: compactSeries(t.series) };
      }
      case "ai_usage": {
        const u = await this.analytics.aiUsage(timeZone, num(args.days, 30, 365));
        return { ...u, series: compactSeries(u.series) };
      }
      case "error_logs": {
        const level = args.level === "warn" || args.level === "error" ? args.level : undefined;
        const l = await this.analytics.logs({ level, q: str(args.query), limit: num(args.limit, 20, 50) });
        return { summary: l.summary, logs: l.data, total: l.pagination.total };
      }
      default:
        return { error: `Unknown tool ${name}` };
    }
  }
}

/** Only non-zero days, so long series fit the model's context. */
function compactSeries(series: Record<string, Array<{ date: string; value: number }>>) {
  return Object.fromEntries(Object.entries(series).map(([k, points]) => [k, points.filter((p) => p.value > 0)]));
}

export const adminAssistantService = new AdminAssistantService();
