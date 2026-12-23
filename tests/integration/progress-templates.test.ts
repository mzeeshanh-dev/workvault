/**
 * Templates, document categories, progress reports and the structured AI actions.
 * Real route handlers + real MongoDB; Groq is a programmable fake (MOCKED PROVIDER).
 */
import { describe, it, expect, beforeAll } from "vitest";
import mongoose from "mongoose";
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph } from "docx";
import { useTestDatabase } from "../helpers/db";
import { TestClient, ORIGIN } from "../helpers/http";
import { FakeGroq, completion } from "../helpers/fake-groq";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { POST as createDoc, GET as listDocs } from "@/app/api/v1/documents/route";
import { GET as getDoc } from "@/app/api/v1/documents/[id]/route";
import { GET as listTemplates, POST as createTemplate } from "@/app/api/v1/templates/route";
import { DELETE as deleteTemplate } from "@/app/api/v1/templates/[id]/route";
import { POST as parseTemplate } from "@/app/api/v1/templates/parse/route";
import { GET as listReports, POST as createReport } from "@/app/api/v1/projects/[id]/progress-reports/route";
import { GET as getReport, PATCH as patchReport } from "@/app/api/v1/progress-reports/[id]/route";
import { GET as listEntries, POST as addEntry } from "@/app/api/v1/progress-reports/[id]/entries/route";
import { GET as entryDates } from "@/app/api/v1/progress-reports/[id]/dates/route";
import { GET as exportReport } from "@/app/api/v1/progress-reports/[id]/export/route";
import { PATCH as patchEntry, DELETE as deleteEntry } from "@/app/api/v1/progress-entries/[id]/route";
import { GroqClient } from "@/modules/groq/groq-client";
import { GroqService } from "@/modules/groq/groq.service";
import { AiStructuredService } from "@/modules/ai-writing/ai-structured.service";
import { NextRequest } from "next/server";

useTestDatabase("progress");

let n = 0;
async function account() {
  const client = new TestClient();
  const reg = await client.call(register, "POST", "/api/v1/auth/register", { name: "Planner", email: `p${++n}@example.com`, password: "password-1234", timezone: "Asia/Karachi" });
  const data = reg.json?.data as { user: { id: string }; workspace: { id: string } };
  const proj = await client.call(createProject, "POST", "/api/v1/projects", { name: `Project ${n}` });
  return { client, userId: new mongoose.Types.ObjectId(data.user.id), workspaceId: new mongoose.Types.ObjectId(data.workspace.id), projectId: (proj.json?.data as { _id: string })._id };
}

describe("Templates and document categories", () => {
  it("lists built-in templates and creates a document from one (centered H1 + sections)", async () => {
    const { client, projectId } = await account();
    const list = await client.call(listTemplates, "GET", "/api/v1/templates?category=documentation");
    const ids = (list.json?.data as Array<{ id: string }>).map((t) => t.id);
    expect(ids).toContain("builtin:software-project");
    expect(ids).not.toContain("builtin:stakeholder-register");

    const res = await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title: "System Docs", templateId: "builtin:software-project" });
    expect(res.status).toBe(201);
    const doc = res.json?.data as { _id: string; category: string };
    expect(doc.category).toBe("documentation");
    const full = (await client.call(getDoc, "GET", "/x", undefined, { id: doc._id })).json?.data as { content: { content: Array<{ type: string; attrs?: Record<string, unknown> }> }; plainText: string };
    expect(full.content.content[0]).toMatchObject({ type: "heading", attrs: { level: 1, textAlign: "center" } });
    expect(full.plainText).toContain("1. Project Overview");
  });

  it("separates stakeholder documents from documentation", async () => {
    const { client, projectId } = await account();
    await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title: "Docs" });
    await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title: "Stakeholders", templateId: "builtin:stakeholder-register" });
    const docs = await client.call(listDocs, "GET", `/api/v1/documents?projectId=${projectId}&category=documentation`);
    const st = await client.call(listDocs, "GET", `/api/v1/documents?projectId=${projectId}&category=stakeholders`);
    expect((docs.json?.data as Array<{ title: string }>).map((d) => d.title)).toEqual(["Docs"]);
    expect((st.json?.data as Array<{ title: string }>).map((d) => d.title)).toEqual(["Stakeholders"]);
  });

  it("creates, uses and deletes custom templates, isolated per workspace", async () => {
    const a = await account();
    const b = await account();
    const created = await a.client.call(createTemplate, "POST", "/api/v1/templates", {
      name: "Sprint Review",
      mode: "strict",
      sections: [{ title: "Demo", layout: "bullets" }, { title: "Metrics", layout: "table", columns: ["Metric", "Value"] }],
    });
    expect(created.status).toBe(201);
    const id = (created.json?.data as { id: string }).id;

    const inB = await b.client.call(listTemplates, "GET", "/api/v1/templates");
    expect((inB.json?.data as Array<{ id: string }>).map((t) => t.id)).not.toContain(id);
    const misuse = await b.client.call(createDoc, "POST", "/api/v1/documents", { projectId: b.projectId, title: "x", templateId: id });
    expect(misuse.status).toBe(404);

    const doc = await a.client.call(createDoc, "POST", "/api/v1/documents", { projectId: a.projectId, title: "Review 1", templateId: id });
    expect(doc.status).toBe(201);
    expect((await b.client.call(deleteTemplate, "DELETE", "/x", undefined, { id })).status).toBe(404);
    expect((await a.client.call(deleteTemplate, "DELETE", "/x", undefined, { id })).status).toBe(200);
  });

  it("reads headings from an uploaded Word template", async () => {
    const { client } = await account();
    const docx = await Packer.toBuffer(
      new DocxDocument({
        sections: [
          {
            children: [
              new Paragraph({ heading: HeadingLevel.HEADING_1, text: "Executive Summary" }),
              new Paragraph({ text: "Short overview." }),
              new Paragraph({ heading: HeadingLevel.HEADING_2, text: "Milestones" }),
            ],
          },
        ],
      })
    );
    const form = new FormData();
    form.append("file", new File([new Uint8Array(docx)], "company-template.docx"));
    const req = new NextRequest(`${ORIGIN}/api/v1/templates/parse`, {
      method: "POST",
      body: form,
      headers: { host: "localhost:3000", origin: ORIGIN, cookie: `wv_access_token=${client.cookie("wv_access_token")}` },
    });
    const res = await parseTemplate(req, { params: {} });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.sections.map((s: { title: string; level: number }) => [s.title, s.level])).toEqual([
      ["Executive Summary", 1],
      ["Milestones", 2],
    ]);
  });
});

describe("Progress reports", () => {
  let ctx: Awaited<ReturnType<typeof account>>;
  let reportId: string;

  beforeAll(async () => {
    ctx = await account();
    const res = await ctx.client.call(createReport, "POST", "/x", { title: "Daily Progress" }, { id: ctx.projectId });
    expect(res.status).toBe(201);
    reportId = (res.json?.data as { _id: string })._id;
  });

  it("creates a report with the default work-log columns", async () => {
    const r = (await ctx.client.call(getReport, "GET", "/x", undefined, { id: reportId })).json?.data as { columns: Array<{ key: string; kind: string; aiSummarize: boolean }>; cadence: string };
    expect(r.cadence).toBe("daily");
    expect(r.columns.map((c) => c.key)).toEqual(["module", "member", "stakeholder", "status", "description"]);
    expect(r.columns.find((c) => c.key === "description")).toMatchObject({ kind: "longtext", aiSummarize: true });
  });

  it("adds dated entries, learns new dropdown values, and lists entry dates", async () => {
    const add = (date: string, module: string, description: string) =>
      ctx.client.call(addEntry, "POST", "/x", { date, values: { module, member: "Ali", description, unknown_column: "dropped" } }, { id: reportId });
    expect((await add("2026-10-30", "Prompt learning", "Trained the baseline")).status).toBe(201);
    expect((await add("2026-11-01", "Auth", "Fixed refresh tokens")).status).toBe(201);
    expect((await add("2026-11-02", "Auth", "Tested logout")).status).toBe(201);

    const r = (await ctx.client.call(getReport, "GET", "/x", undefined, { id: reportId })).json?.data as { columns: Array<{ key: string; options: string[] }> };
    expect(r.columns.find((c) => c.key === "module")?.options).toEqual(["Prompt learning", "Auth"]);

    const dates = await ctx.client.call(entryDates, "GET", "/x", undefined, { id: reportId });
    expect(dates.json?.data).toEqual(["2026-10-30", "2026-11-01", "2026-11-02"]);

    const entries = (await ctx.client.call(listEntries, "GET", "/x?from=2026-11-01&to=2026-11-02", undefined, { id: reportId })).json?.data as Array<{ values: Record<string, string> }>;
    expect(entries).toHaveLength(2);
    expect(entries[0].values).not.toHaveProperty("unknown_column");
  });

  it("rejects invalid entries", async () => {
    expect((await ctx.client.call(addEntry, "POST", "/x", { date: "2026-13-45", values: { module: "x" } }, { id: reportId })).status).toBe(400);
    expect((await ctx.client.call(addEntry, "POST", "/x", { date: "2026-11-02", values: {} }, { id: reportId })).status).toBe(400);
  });

  it("edits and deletes entries; keeps the original wording when AI was used", async () => {
    const res = await ctx.client.call(addEntry, "POST", "/x", { date: "2026-11-02", values: { description: "draft" } }, { id: reportId });
    const id = (res.json?.data as { _id: string })._id;
    const upd = await ctx.client.call(
      patchEntry,
      "PATCH",
      "/x",
      { date: "2026-11-02", values: { description: "Completed the draft." }, originalValues: { description: "draft" }, details: { status: "completed", blockers: [], nextSteps: [] } },
      { id }
    );
    expect(upd.status).toBe(200);
    expect(upd.json?.data).toMatchObject({ values: { description: "Completed the draft." }, originalValues: { description: "draft" }, details: { status: "completed" } });
    expect((await ctx.client.call(deleteEntry, "DELETE", "/x", undefined, { id })).status).toBe(200);
  });

  it("exports only ranges whose dates exist in the database", async () => {
    const call = (q: string) => ctx.client.call(exportReport, "GET", `/api/v1/progress-reports/${reportId}/export?${q}`, undefined, { id: reportId });
    expect((await call("format=pdf&from=2026-10-31&to=2026-11-02")).status).toBe(400); // 31st has no entries
    expect((await call("format=pdf&from=2026-11-02&to=2026-10-30")).status).toBe(400); // reversed
    const pdf = await call("format=pdf&from=2026-10-30&to=2026-11-02");
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.text.startsWith("%PDF")).toBe(true);
    const docx = await call("format=docx&from=2026-11-01&to=2026-11-02");
    expect(docx.status).toBe(200);
    expect(docx.text.startsWith("PK")).toBe(true);
  });

  it("lets users edit columns, and isolates reports between workspaces", async () => {
    const upd = await ctx.client.call(
      patchReport,
      "PATCH",
      "/x",
      { columns: [{ key: "module", label: "Module", kind: "select", options: ["Auth"] }, { key: "description", label: "Progress", kind: "longtext", aiSummarize: true }] },
      { id: reportId }
    );
    expect(upd.status).toBe(200);
    const other = await account();
    expect((await other.client.call(getReport, "GET", "/x", undefined, { id: reportId })).status).toBe(404);
    expect((await other.client.call(addEntry, "POST", "/x", { date: "2026-11-02", values: { module: "x" } }, { id: reportId })).status).toBe(404);
    expect((await other.client.call(listReports, "GET", "/x", undefined, { id: ctx.projectId })).status).toBe(404);
  });
});

describe("Structured AI actions (mocked Groq)", () => {
  const KEY = "gsk_SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS";

  async function setup() {
    const a = await account();
    const fake = new FakeGroq();
    const groq = new GroqService(new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch }));
    await groq.addCredential(a.userId, { label: "Key", apiKey: KEY });
    return { ...a, fake, ai: new AiStructuredService(groq) };
  }

  it("AI Documenter returns validated sections and passes template guidance", async () => {
    const { client, projectId, workspaceId, userId, fake, ai } = await setup();
    const doc = (await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title: "Notes", templateId: "builtin:decision-record" })).json?.data as { _id: string };
    fake.onChat(KEY, () => completion(JSON.stringify({ sections: [{ heading: "Context", level: 2, layout: "paragraph", paragraphs: ["We need auth."] }] }), { prompt_tokens: 300, completion_tokens: 60 }));
    fake.reset();
    const res = await ai.documentStructure(workspaceId, userId, { documentId: new mongoose.Types.ObjectId(doc._id), text: "we need auth, chose jwt because stateless" });
    expect(res.sections[0]).toMatchObject({ heading: "Context", layout: "paragraph" });
    const prompt = fake.chatCalls()[0].body?.messages?.[1].content ?? "";
    expect(prompt).toContain('Template "Technical Decision Record"');
    expect(prompt).toContain("use exactly these section headings");
  });

  it("AI Progress Summarizer returns professional wording and extracted fields", async () => {
    const { client, projectId, workspaceId, userId, fake, ai } = await setup();
    const report = (await client.call(createReport, "POST", "/x", { title: "Daily" }, { id: projectId })).json?.data as { _id: string };
    fake.onChat(KEY, () =>
      completion(JSON.stringify({ summary: "Resolved login and refresh-token issues; edge cases remain.", activity: "Authentication fixes", outcome: "", status: "in_progress", blockers: [], nextSteps: ["Test edge cases"] }))
    );
    fake.reset();
    const res = await ai.progressSummary(workspaceId, userId, { reportId: new mongoose.Types.ObjectId(report._id), text: "fixed login thing and refresh token, edge cases left", context: { module: "Auth", hacked: "ignored" } });
    expect(res).toMatchObject({ status: "in_progress", nextSteps: ["Test edge cases"], original: "fixed login thing and refresh token, edge cases left" });
    const prompt = fake.chatCalls()[0].body?.messages?.[1].content ?? "";
    expect(prompt).toContain("Module: Auth");
    expect(prompt).not.toContain("hacked");
    expect(fake.chatCalls()[0].body?.max_completion_tokens).toBe(800);
  });

  it("rejects unusable structured output", async () => {
    const { client, projectId, workspaceId, userId, fake, ai } = await setup();
    const report = (await client.call(createReport, "POST", "/x", { title: "Daily" }, { id: projectId })).json?.data as { _id: string };
    fake.onChat(KEY, () => completion("Sure! Here is a summary of your day."));
    await expect(ai.progressSummary(workspaceId, userId, { reportId: new mongoose.Types.ObjectId(report._id), text: "did stuff today", context: {} })).rejects.toMatchObject({ code: "AI_INVALID_OUTPUT" });
  });
});
