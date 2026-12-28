/**
 * Same-day merging, project modules and per-project report columns through the real API
 * routes and MongoDB. Groq is a programmable fake (MOCKED PROVIDER).
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { setupTestDatabase } from "../helpers/db";
import { FakeGroq, completion, groqError, toolCalls } from "../helpers/fake-groq";
import { KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq } from "../helpers/fixtures";
import { POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { GET as sameDay } from "@/app/api/v1/progress-entries/same-day/route";
import { GET as entryVersions } from "@/app/api/v1/progress-entries/[id]/versions/route";
import { GET as getProject, PATCH as patchProject } from "@/app/api/v1/projects/[id]/route";
import { GET as report } from "@/app/api/v1/reports/route";
import { POST as ask } from "@/app/api/v1/assistant/ask/route";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import type { ProgressEntry as EntryView, ReportPreview } from "@/lib/api/types";

setupTestDatabase("same_day");

let fake: FakeGroq;
let lastNote = "";
beforeEach(() => {
  fake = installFakeGroq(new FakeGroq());
  fake.onChat(KEYS.A, (call) => {
    if (call.body?.max_completion_tokens === 1) return completion("OK");
    lastNote = String(call.body?.messages?.at(-1)?.content ?? "");
    return completion(JSON.stringify({ summary: `Structured ${lastNote.length} chars`, description: "d", workItems: [{ text: "w", status: "implemented" }] }));
  });
});
afterAll(() => vi.unstubAllGlobals());

async function setup(projectExtra: Record<string, unknown> = {}) {
  const account = await createAccount({ timezone: "Asia/Karachi" });
  await addGroqKey(account, KEYS.A);
  const projectId = await createProjectFor(account, `Crop ${Math.random().toString(36).slice(2, 7)}`, projectExtra);
  return { ...account, projectId };
}

type CreateResult = { entry: EntryView; replayed: boolean; sameDay: { action: string; added: number; duplicates: number } | null };
const created = (res: { json?: { data?: unknown } }) => res.json?.data as CreateResult;

describe("Same-day merge", () => {
  it("merges a second note for the same day into the existing entry, keeps a version and re-structures the whole note", async () => {
    const { client, projectId } = await setup();
    const first = await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-24", originalInput: "Fixed the dashboard graphs." });
    expect(first.status).toBe(201);
    const id = created(first).entry.id;

    const second = await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-24", originalInput: "Fixed the dashboard graphs. Verified crop water outputs.", tags: ["qa"] });
    expect(second.status).toBe(200);
    const merged = created(second);
    expect(merged.entry.id).toBe(id);
    expect(merged.sameDay).toEqual({ action: "merged", added: 1, duplicates: 1 });
    expect(merged.entry.originalInput).toBe("Fixed the dashboard graphs.\n\nVerified crop water outputs.");
    expect(merged.entry.tags).toEqual(["qa"]);
    expect(merged.entry.revision).toBe(2);
    // The AI structured the merged text (old + new), not just the new note.
    expect(lastNote).toContain("Fixed the dashboard graphs.\n\nVerified crop water outputs.");
    expect(merged.entry.enrichment.status).toBe("completed");
    expect(merged.entry.insights?.summary).toMatch(/^Structured/);

    const versions = await client.call(entryVersions, "GET", "/x", undefined, { id });
    expect((versions.json?.data as Array<{ originalInput: string }>)[0].originalInput).toBe("Fixed the dashboard graphs.");
    expect(await ProgressEntry.countDocuments({ projectId })).toBe(1);
  });

  it("does nothing (and calls no AI) when the new note adds nothing", async () => {
    const { client, projectId } = await setup();
    await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-20", originalInput: "Reviewed the auth flow." });
    fake.reset();
    const again = created(await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-20", originalInput: "reviewed the auth flow" }));
    expect(again.sameDay).toMatchObject({ action: "unchanged", added: 0 });
    expect(again.entry.revision).toBe(1);
    expect(fake.chatCalls()).toHaveLength(0);
  });

  it("replaces on request, and saves separately on request", async () => {
    const { client, projectId } = await setup();
    await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-19", originalInput: "Old text for the day." });
    const replaced = created(await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-19", originalInput: "Completely new summary.", sameDay: "replace" }));
    expect(replaced.sameDay?.action).toBe("replaced");
    expect(replaced.entry.originalInput).toBe("Completely new summary.");
    const separate = await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-19", originalInput: "A separate note.", sameDay: "separate" });
    expect(separate.status).toBe(201);
    expect(await ProgressEntry.countDocuments({ projectId, workDate: "2026-12-19" })).toBe(2);
  });

  it("only merges the author's own entries; another member's same-day entry is never touched", async () => {
    const a = await setup();
    const b = await setup();
    await a.client.call(createEntry, "POST", "/x", { projectId: a.projectId, workDate: "2026-12-18", originalInput: "A's work." });
    // B cannot even look up A's project.
    const lookup = await b.client.call(sameDay, "GET", `/x?projectId=${a.projectId}&workDate=2026-12-18`);
    expect(lookup.status).toBe(404);
    const write = await b.client.call(createEntry, "POST", "/x", { projectId: a.projectId, workDate: "2026-12-18", originalInput: "B's work." });
    expect(write.status).toBe(404);
    expect((await ProgressEntry.findOne({ projectId: a.projectId }).lean())!.originalInput).toBe("A's work.");
  });

  it("reports the existing entry for a day so the UI can announce the merge", async () => {
    const { client, projectId } = await setup();
    const none = await client.call(sameDay, "GET", `/x?projectId=${projectId}&workDate=2026-12-17`);
    expect(none.json?.data).toBeNull();
    const e = created(await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-17", originalInput: "Something done." }));
    const found = await client.call(sameDay, "GET", `/x?projectId=${projectId}&workDate=2026-12-17`);
    expect((found.json?.data as EntryView).id).toBe(e.entry.id);
    expect((await client.call(sameDay, "GET", `/x?projectId=${projectId}&workDate=bad`)).status).toBe(400);
  });
});

describe("Project modules", () => {
  const modules = [{ name: "Dashboard" }, { name: "Water Engine", description: "CWR calculations" }];

  it("stores modules and report columns at creation and validates the entry's module", async () => {
    const { client, projectId } = await setup({ modules, reportColumns: ["module", "status", "pending"] });
    const project = (await client.call(getProject, "GET", "/x", undefined, { id: projectId })).json?.data as { modules: Array<{ name: string }>; reportColumns: string[] };
    expect(project.modules.map((m) => m.name)).toEqual(["Dashboard", "Water Engine"]);
    // Date and summary are always present; order is canonical.
    expect(project.reportColumns).toEqual(["date", "module", "summary", "status", "pending"]);

    const ok = created(await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-24", originalInput: "Graph fixes.", moduleName: "dashboard" }));
    expect(ok.entry.moduleName).toBe("Dashboard");
    const bad = await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Graph fixes.", moduleName: "Billing" });
    expect(bad.status).toBe(400);

    // A different module on the same day is a different entry, not a merge.
    const other = await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-24", originalInput: "CWR checks.", moduleName: "Water Engine" });
    expect(other.status).toBe(201);
    const general = await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-24", originalInput: "Standup notes." });
    expect(general.status).toBe(201);
    expect(await ProgressEntry.countDocuments({ projectId, workDate: "2026-12-24" })).toBe(3);
  });

  it("rejects duplicate module names and lets the owner edit modules later", async () => {
    const { client, projectId } = await setup();
    const dup = await client.call(patchProject, "PATCH", "/x", { modules: [{ name: "API" }, { name: "api" }] }, { id: projectId });
    expect(dup.status).toBe(400);
    const ok = await client.call(patchProject, "PATCH", "/x", { modules: [{ name: "API" }], reportColumns: ["tags"] }, { id: projectId });
    expect(ok.status).toBe(200);
    expect((ok.json?.data as { modules: Array<{ name: string }> }).modules.map((m) => m.name)).toEqual(["API"]);
  });

  it("builds reports with the project's columns, module filter, orientation and cover options", async () => {
    const { client, projectId } = await setup({ modules, reportColumns: ["module", "status"] });
    await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-22", originalInput: "Dashboard graphs.", moduleName: "Dashboard" });
    await client.call(createEntry, "POST", "/x", { projectId, workDate: "2026-12-23", originalInput: "CWR checks.", moduleName: "Water Engine" });

    const q = `projectId=${projectId}&from=2026-12-01&to=2026-12-31`;
    const preview = (await client.call(report, "GET", `/x?${q}&format=json&preparedFor=Steering%20Committee&orientation=portrait&coverLetter=false`)).json?.data as ReportPreview;
    expect(preview.columns).toEqual(["date", "module", "summary", "status"]);
    expect(preview.orientation).toBe("portrait");
    expect(preview.coverLetter).toBe(false);
    expect(preview.preparedFor).toBe("Steering Committee");
    expect(preview.preparedBy.email).toMatch(/@example\.com$/);
    expect(preview.highlights.modules).toEqual(expect.arrayContaining([{ name: "Dashboard", entries: 1 }, { name: "Water Engine", entries: 1 }]));
    expect(preview.highlights.itemsDone).toBe(2);

    const filtered = (await client.call(report, "GET", `/x?${q}&format=json&moduleName=Dashboard`)).json?.data as ReportPreview;
    expect(filtered.totals.entries).toBe(1);
    expect(filtered.moduleName).toBe("Dashboard");

    for (const orientation of ["portrait", "landscape"]) {
      const pdf = await client.call(report, "GET", `/x?${q}&format=pdf&orientation=${orientation}`);
      expect(pdf.status).toBe(200);
      expect(pdf.text.startsWith("%PDF-")).toBe(true);
    }
    expect((await client.call(report, "GET", `/x?${q}&orientation=sideways`)).status).toBe(400);
  });
});

describe("Model capability routing (MOCKED PROVIDER)", () => {
  it("sends JSON and tool requests to a capable model when the key is set to a weak one", async () => {
    const { client, projectId, userId } = await setup();
    await GroqCredential.updateMany({ userId }, { $set: { preferredModel: "allam-2-7b", availableModels: ["allam-2-7b", "openai/gpt-oss-120b"] } });
    fake.reset();
    const res = created(await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Shipped the export." }));
    expect(res.entry.enrichment.status).toBe("completed");
    expect(fake.chatCalls().at(-1)?.body?.model).toBe("openai/gpt-oss-120b");
  });

  it("retries once with a capable model when Groq says the model cannot call tools", async () => {
    const { client, userId } = await setup();
    await GroqCredential.updateMany({ userId }, { $set: { preferredModel: "some-new-small-model", availableModels: ["some-new-small-model", "llama-3.3-70b-versatile"] } });
    fake.onChat(KEYS.A, (call) => {
      if (call.body?.tools && call.body.model === "some-new-small-model") return groqError(400, "invalid_request_error", "`tool calling` is not supported with this model");
      if (call.body?.tools) return toolCalls([{ name: "search_project_activity", args: { query: "export" } }]);
      return completion("Nothing is recorded about that yet.");
    });
    fake.reset();
    const res = await client.call(ask, "POST", "/x", { question: "What did I do on exports?" });
    expect(res.status).toBe(200);
    const models = fake.chatCalls().map((c) => c.body?.model);
    expect(models[0]).toBe("some-new-small-model");
    expect(models[1]).toBe("llama-3.3-70b-versatile");
  });
});
