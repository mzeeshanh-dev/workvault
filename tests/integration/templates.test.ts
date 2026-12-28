/**
 * Templates, note categories and the AI Documenter. Real route handlers + real MongoDB; Groq is
 * a programmable fake (MOCKED PROVIDER).
 */
import { describe, it, expect } from "vitest";
import mongoose from "mongoose";
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph } from "docx";
import { NextRequest } from "next/server";
import { setupTestDatabase } from "../helpers/db";
import { TestClient, ORIGIN } from "../helpers/http";
import { FakeGroq, completion } from "../helpers/fake-groq";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { POST as createDoc, GET as listDocs } from "@/app/api/v1/documents/route";
import { GET as getDoc } from "@/app/api/v1/documents/[id]/route";
import { GET as listTemplates, POST as createTemplate } from "@/app/api/v1/templates/route";
import { DELETE as deleteTemplate } from "@/app/api/v1/templates/[id]/route";
import { POST as parseTemplate } from "@/app/api/v1/templates/parse/route";
import { GroqClient } from "@/modules/groq/groq-client";
import { GroqCredentialService } from "@/modules/groq/groq-credential.service";
import { GroqGateway } from "@/modules/groq/groq-gateway.service";
import { AiStructuredService } from "@/modules/ai-writing/ai-structured.service";

setupTestDatabase("templates");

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
    const res = await parseTemplate(req, { params: Promise.resolve({}) });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.data.sections.map((s: { title: string; level: number }) => [s.title, s.level])).toEqual([
      ["Executive Summary", 1],
      ["Milestones", 2],
    ]);
  });
});

describe("Structured AI actions (mocked Groq)", () => {
  const KEY = "gsk_SSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSSS";

  async function setup() {
    const a = await account();
    const fake = new FakeGroq();
    const client = new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch });
    await new GroqCredentialService(client).addCredential(a.userId, { label: "Key", apiKey: KEY });
    return { ...a, fake, ai: new AiStructuredService(new GroqGateway(client)) };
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

  it("rejects unusable structured output", async () => {
    const { client, projectId, workspaceId, userId, fake, ai } = await setup();
    const doc = (await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title: "Notes" })).json?.data as { _id: string };
    fake.onChat(KEY, () => completion("Sure! Here is your document."));
    await expect(ai.documentStructure(workspaceId, userId, { documentId: new mongoose.Types.ObjectId(doc._id), text: "some notes about the auth module" })).rejects.toMatchObject({ code: "AI_INVALID_OUTPUT" });
  });
});
