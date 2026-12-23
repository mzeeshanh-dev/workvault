/**
 * Records assistant: real MongoDB retrieval + real service logic; Groq is a programmable fake
 * (MOCKED PROVIDER). Verifies scoping, date handling, grounding and citation validation.
 */
import { describe, it, expect, beforeAll } from "vitest";
import mongoose from "mongoose";
import { useTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { FakeCall, FakeGroq, completion } from "../helpers/fake-groq";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { POST as createDoc } from "@/app/api/v1/documents/route";
import { PATCH as patchDoc } from "@/app/api/v1/documents/[id]/route";
import { POST as createReport } from "@/app/api/v1/projects/[id]/progress-reports/route";
import { POST as addEntry } from "@/app/api/v1/progress-reports/[id]/entries/route";
import { GET as getConversation } from "@/app/api/v1/assistant/conversations/[id]/route";
import { GroqClient } from "@/modules/groq/groq-client";
import { GroqService } from "@/modules/groq/groq.service";
import { AssistantService, fallbackTerms } from "@/modules/assistant/assistant.service";

useTestDatabase("assistant");

const KEY = "gsk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

let plan: { searchTerms: string[]; dateFrom: string | null; dateTo: string | null } = { searchTerms: [], dateFrom: null, dateTo: null };
let answerOverride: string | null = null;

const isPlanner = (c: FakeCall) => (c.body?.messages?.[0]?.content ?? "").includes("search plan");
const isAnswer = (c: FakeCall) => (c.body?.messages?.[0]?.content ?? "").includes("records assistant");

/** Planner returns `plan`; the answerer cites every non-project source it was given. */
function responder(call: FakeCall) {
  if (isPlanner(call)) return completion(JSON.stringify(plan));
  if (isAnswer(call)) {
    if (answerOverride) return completion(answerOverride);
    const user = call.body?.messages?.[1]?.content ?? "";
    const refs = Array.from(user.matchAll(/\[(S\d+)\] (Progress entry|Documentation)/g), (m) => m[1]);
    return completion(JSON.stringify({ answer: refs.map((r) => `- Work recorded [${r}]`).join("\n") || "Nothing relevant.", sources: refs, insufficient: refs.length === 0 }));
  }
  return completion("OK");
}

let n = 0;
async function setup() {
  const client = new TestClient();
  const reg = await client.call(register, "POST", "/api/v1/auth/register", { name: "Owner", email: `as${++n}@example.com`, password: "password-1234", timezone: "Asia/Karachi" });
  const data = reg.json?.data as { user: { id: string }; workspace: { id: string } };
  const fake = new FakeGroq();
  const groq = new GroqService(new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch }));
  const userId = new mongoose.Types.ObjectId(data.user.id);
  await groq.addCredential(userId, { label: "Key", apiKey: KEY });
  fake.onChat(KEY, responder);

  const project = async (name: string) => (await client.call(createProject, "POST", "/api/v1/projects", { name, description: `${name} description` })).json?.data as { _id: string };
  const report = async (pid: string) => (await client.call(createReport, "POST", "/x", { title: "Daily" }, { id: pid })).json?.data as { _id: string };
  const entry = async (rid: string, date: string, module: string, description: string) =>
    client.call(addEntry, "POST", "/x", { date, values: { module, member: "Zeeshan", description } }, { id: rid });

  return { client, fake, userId, workspaceId: new mongoose.Types.ObjectId(data.workspace.id), assistant: new AssistantService(groq), project, report, entry };
}

describe("Records assistant", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  let crop: { _id: string };
  let health: { _id: string };

  beforeAll(async () => {
    ctx = await setup();
    crop = await ctx.project("Crop Monitoring");
    health = await ctx.project("HealthChain");
    const cropReport = await ctx.report(crop._id);
    const healthReport = await ctx.report(health._id);
    await ctx.entry(cropReport._id, "2026-10-27", "Sensors", "Calibrated the soil moisture sensors");
    await ctx.entry(cropReport._id, "2026-10-29", "Auth", "Fixed refresh token rotation bug");
    await ctx.entry(cropReport._id, "2026-11-03", "Auth", "Tested logout edge cases");
    await ctx.entry(healthReport._id, "2026-10-28", "Auth", "Implemented doctor verification login");

    const doc = (await ctx.client.call(createDoc, "POST", "/api/v1/documents", { projectId: crop._id, title: "Architecture" })).json?.data as { _id: string };
    await ctx.client.call(
      patchDoc,
      "PATCH",
      "/x",
      {
        expectedRevision: 1,
        content: {
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Data Storage" }] },
            { type: "paragraph", content: [{ type: "text", text: "Sensor readings are stored in MongoDB time-series collections." }] },
            { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Deployment" }] },
            { type: "paragraph", content: [{ type: "text", text: "Deployed on Vercel." }] },
          ],
        },
      },
      { id: doc._id }
    );
  });

  it("answers a date-range question from progress entries of the selected project only, with dates and timestamps", async () => {
    plan = { searchTerms: ["auth"], dateFrom: "2026-10-26", dateTo: "2026-11-01" };
    ctx.fake.reset();
    const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "pichle hafte maine kya kaam kiya?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });

    const sources = res.message.sources;
    expect(sources.map((s) => s.date)).toEqual(["2026-10-27", "2026-10-29"]); // 2026-11-03 is outside the range
    expect(sources.every((s) => s.projectName === "Crop Monitoring" && s.kind === "progress" && s.timestamp)).toBe(true);
    expect(res.message.content).toContain("[S2]");

    const answerCall = ctx.fake.chatCalls().find(isAnswer)!;
    const prompt = answerCall.body?.messages?.[1].content ?? "";
    expect(prompt).toContain("Calibrated the soil moisture sensors");
    expect(prompt).not.toContain("doctor verification"); // other project never sent
    expect(answerCall.body?.messages?.[0].content).toContain("Never invent");
    const plannerPrompt = ctx.fake.chatCalls().find(isPlanner)!.body?.messages?.[0].content ?? "";
    expect(plannerPrompt).toMatch(/Today is \d{4}-\d{2}-\d{2}/);
  });

  it("searches all projects when none is selected", async () => {
    plan = { searchTerms: ["login"], dateFrom: null, dateTo: null };
    const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "login related work?", projectIds: [] });
    const projects = new Set(res.message.sources.map((s) => s.projectName));
    expect(projects.has("HealthChain")).toBe(true);
  });

  it("finds documentation sections by keyword and links to the document", async () => {
    plan = { searchTerms: ["mongodb", "storage"], dateFrom: null, dateTo: null };
    const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "Where are sensor readings stored?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
    const doc = res.message.sources.find((s) => s.kind === "document");
    expect(doc?.title).toBe("Architecture › Data Storage");
    expect(doc?.href).toMatch(/^\/documents\/[0-9a-f]{24}$/);
  });

  it("says there are no records without calling the model when the date range is empty", async () => {
    plan = { searchTerms: [], dateFrom: "2025-01-01", dateTo: "2025-01-07" };
    ctx.fake.reset();
    const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "What did I do in the first week of January 2025?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
    expect(res.message.insufficient).toBe(true);
    expect(res.message.sources).toEqual([]);
    expect(res.message.content).toContain("couldn't find any records");
    expect(ctx.fake.chatCalls().filter(isAnswer)).toHaveLength(0);
  });

  it("drops citations to sources that do not exist", async () => {
    plan = { searchTerms: ["sensors"], dateFrom: null, dateTo: null };
    answerOverride = JSON.stringify({ answer: "Calibrated sensors [S2] and launched a rocket [S99].", sources: ["S2", "S99"], insufficient: false });
    const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "sensor work?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
    answerOverride = null;
    expect(res.message.content).not.toContain("[S99]");
    expect(res.message.sources.map((s) => s.ref)).toEqual(["S2"]);
  });

  it("still answers when the text indexes have not been built yet (regex fallback)", async () => {
    const { ProgressEntry } = await import("@/infrastructure/database/models/ProgressEntry");
    await ProgressEntry.collection.dropIndex("progress_text");
    try {
      plan = { searchTerms: ["calibrated"], dateFrom: null, dateTo: null };
      const res = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "calibration?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
      expect(res.message.sources.map((s) => s.date)).toEqual(["2026-10-27"]);
    } finally {
      await ProgressEntry.syncIndexes();
    }
  });

  it("falls back to keyword search when the planner output is unusable", async () => {
    expect(fallbackTerms("Maine refresh token ka kya kaam kiya?")).toEqual(["refresh", "token", "kaam"]);
  });

  it("keeps conversation history and sends it with follow-up questions", async () => {
    plan = { searchTerms: ["auth"], dateFrom: null, dateTo: null };
    const first = await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { question: "What auth work was done?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
    ctx.fake.reset();
    await ctx.assistant.ask(ctx.workspaceId, ctx.userId, { conversationId: new mongoose.Types.ObjectId(first.conversationId), question: "And when exactly?", projectIds: [new mongoose.Types.ObjectId(crop._id)] });
    const plannerUser = ctx.fake.chatCalls().find(isPlanner)!.body?.messages?.[1].content ?? "";
    expect(plannerUser).toContain("User: What auth work was done?");

    const stored = await ctx.client.call(getConversation, "GET", "/x", undefined, { id: first.conversationId });
    expect((stored.json?.data as { messages: unknown[] }).messages).toHaveLength(4);
  });

  it("isolates projects and conversations between users", async () => {
    const other = await setup();
    await expect(other.assistant.ask(other.workspaceId, other.userId, { question: "auth?", projectIds: [new mongoose.Types.ObjectId(crop._id)] })).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND" });
    const mine = await ctx.assistant.listConversations(ctx.workspaceId, ctx.userId);
    expect((await other.client.call(getConversation, "GET", "/x", undefined, { id: mine[0].id })).status).toBe(404);
    const otherProject = await other.project("Other");
    plan = { searchTerms: ["auth"], dateFrom: null, dateTo: null };
    const res = await other.assistant.ask(other.workspaceId, other.userId, { question: "auth?", projectIds: [] });
    expect(res.message.sources.every((s) => s.projectId.toString() === otherProject._id)).toBe(true);
  });
});
