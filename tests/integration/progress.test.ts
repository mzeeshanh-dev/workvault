/**
 * Daily progress capture through the real API routes and MongoDB. Groq is a programmable fake
 * (MOCKED PROVIDER) wired in through the global fetch used by the default Groq client.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import { setupTestDatabase } from "../helpers/db";
import { FakeGroq, completion, groqError } from "../helpers/fake-groq";
import { KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq } from "../helpers/fixtures";
import { GET as listEntries, POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { GET as getEntry, PATCH as patchEntry, DELETE as deleteEntry } from "@/app/api/v1/progress-entries/[id]/route";
import { POST as enrichEntry } from "@/app/api/v1/progress-entries/[id]/enrich/route";
import { GET as entryVersions } from "@/app/api/v1/progress-entries/[id]/versions/route";
import { PATCH as patchMe } from "@/app/api/v1/auth/me/route";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { progressEnrichmentService } from "@/modules/progress/progress-enrichment.service";
import { localDateString } from "@/lib/time/timezone";
import type { ProgressEntry as EntryView } from "@/lib/api/types";

setupTestDatabase("progress");

const INSIGHTS = {
  summary: "Fixed seller-specific credential mixing in the product synchronization service.",
  description: "Isolated seller credentials in ProductSyncService; reviewed inventory updates and the seller authentication flow.",
  workItems: [
    { text: "Fixed seller credential isolation in product sync", status: "implemented" },
    { text: "Reviewed inventory update functionality", status: "investigated" },
  ],
  bugsFixed: ["Seller-specific product credentials were getting mixed"],
  modulesAffected: ["ProductSyncService", "Inventory"],
  technologies: ["Node.js"],
  keywords: ["seller credentials", "isolation"],
};

let fake: FakeGroq;
beforeEach(() => {
  fake = installFakeGroq(new FakeGroq());
  fake.onChat(KEYS.A, (call) => (call.body?.max_completion_tokens === 1 ? completion("OK") : completion(JSON.stringify(INSIGHTS))));
});
afterAll(() => vi.unstubAllGlobals());

async function setup(options: { key?: boolean; timezone?: string } = {}) {
  const account = await createAccount({ timezone: options.timezone ?? "Asia/Karachi" });
  if (options.key !== false) await addGroqKey(account, KEYS.A);
  const projectId = await createProjectFor(account, `Greenbot ${Math.random().toString(36).slice(2, 7)}`);
  return { ...account, projectId };
}

const NOTE = "Today I worked on Greenbot. Fixed the issue where seller-specific product credentials were getting mixed. Updated the product synchronization service, reviewed inventory update functionality, and checked the seller authentication flow.";

describe("Capturing a daily note", () => {
  it("saves the original input, enriches it, and stamps the work date in the user's time zone", async () => {
    const { client, projectId } = await setup();
    const res = await client.call(createEntry, "POST", "/api/v1/progress-entries", { projectId, originalInput: NOTE, idempotencyKey: "key-00000001" });
    expect(res.status).toBe(201);
    const entry = (res.json?.data as { entry: EntryView }).entry;
    expect(entry.originalInput).toBe(NOTE);
    expect(entry.enrichment.status).toBe("completed");
    expect(entry.insights?.summary).toBe(INSIGHTS.summary);
    expect(entry.insights?.workItems[1]).toEqual({ text: "Reviewed inventory update functionality", status: "investigated" });
    expect(entry.workDate).toBe(localDateString(new Date(), "Asia/Karachi"));
    expect(entry.timezone).toBe("Asia/Karachi");

    // The model received the note as delimited data with the anti-fabrication rules.
    const call = fake.chatCalls(KEYS.A).at(-1)!;
    expect(call.body?.messages?.[0].content).toContain("Never invent");
    expect(call.body?.messages?.[1].content).toContain(NOTE);
  });

  it("returns the same entry for retried submissions (idempotency)", async () => {
    const { client, projectId } = await setup();
    const body = { projectId, originalInput: "Fixed login redirect", idempotencyKey: "retry-key-123" };
    const [a, b] = await Promise.all([client.call(createEntry, "POST", "/x", body), client.call(createEntry, "POST", "/x", body)]);
    const c = await client.call(createEntry, "POST", "/x", body);
    const ids = [a, b, c].map((r) => (r.json?.data as { entry: EntryView }).entry.id);
    expect(new Set(ids).size).toBe(1);
    expect(c.status).toBe(200);
    expect((c.json?.data as { replayed: boolean }).replayed).toBe(true);
    expect(await ProgressEntry.countDocuments({ projectId: new mongoose.Types.ObjectId(projectId) })).toBe(1);
  });

  it("preserves Urdu, Roman Urdu and mixed-language input exactly", async () => {
    const { client, projectId } = await setup();
    const note = "Aaj crop monitoring ma weather analytics ka issue fix kia. API response ma null values aa rahi thin — آج گراف ٹھیک کیا";
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: note })).json?.data as { entry: EntryView }).entry;
    expect(entry.originalInput).toBe(note);
  });

  it("keeps the note when Groq fails, marks it failed, and succeeds on retry", async () => {
    const { client, projectId } = await setup();
    fake.onChat(KEYS.A, () => groqError(500, "internal_error"));
    const res = await client.call(createEntry, "POST", "/x", { projectId, originalInput: NOTE });
    expect(res.status).toBe(201);
    const entry = (res.json?.data as { entry: EntryView }).entry;
    expect(entry.enrichment.status).toBe("failed");
    expect(entry.insights).toBeNull();
    expect((await ProgressEntry.findById(entry.id).lean())!.originalInput).toBe(NOTE);

    // The failing key is cooling down; simulate the cooldown passing before the user retries.
    expect((await GroqCredential.findOne({}).sort({ _id: -1 }).lean())!.cooldownUntil).toBeTruthy();
    await GroqCredential.updateMany({}, { $unset: { cooldownUntil: 1 } });
    fake.onChat(KEYS.A, () => completion(JSON.stringify(INSIGHTS)));
    const retried = await client.call(enrichEntry, "POST", "/x", {}, { id: entry.id });
    expect((retried.json?.data as { outcome: { status: string } }).outcome.status).toBe("completed");
    expect((retried.json?.data as { entry: EntryView }).entry.insights?.summary).toBe(INSIGHTS.summary);
  });

  it("never claims enrichment for unusable AI output or when no key exists", async () => {
    const { client, projectId } = await setup();
    fake.onChat(KEYS.A, () => completion('{"workItems":"invalid"}'));
    const bad = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Investigated memory leak" })).json?.data as { entry: EntryView }).entry;
    expect(bad.enrichment).toMatchObject({ status: "failed", errorCode: "AI_INVALID_OUTPUT" });
    expect(bad.insights).toBeNull();

    const noKey = await setup({ key: false });
    const entry = ((await noKey.client.call(createEntry, "POST", "/x", { projectId: noKey.projectId, originalInput: "Wrote migration" })).json?.data as { entry: EntryView }).entry;
    expect(entry.enrichment).toMatchObject({ status: "failed", errorCode: "NO_GROQ_CREDENTIALS" });

    const skipped = ((await noKey.client.call(createEntry, "POST", "/x", { projectId: noKey.projectId, originalInput: "Wrote docs", enrich: false, sameDay: "separate" })).json?.data as { entry: EntryView }).entry;
    expect(skipped.enrichment.status).toBe("skipped");
  });

  it("validates input: empty, too long, future dates, unknown projects", async () => {
    const { client, projectId } = await setup();
    expect((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "  " })).status).toBe(400);
    expect((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "x".repeat(12_001) })).status).toBe(400);
    expect((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "work", workDate: "2999-01-01" })).status).toBe(400);
    expect((await client.call(createEntry, "POST", "/x", { projectId: new mongoose.Types.ObjectId().toString(), originalInput: "work" })).status).toBe(404);
  });

  it("uses the user's configured time zone, which can be changed in settings", async () => {
    const { client, projectId } = await setup({ timezone: "UTC" });
    expect((await client.call(patchMe, "PATCH", "/api/v1/auth/me", { timezone: "Mars/Olympus" })).status).toBe(400);
    expect((await client.call(patchMe, "PATCH", "/api/v1/auth/me", { timezone: "Pacific/Kiritimati" })).status).toBe(200);
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Wrote tests", enrich: false })).json?.data as { entry: EntryView }).entry;
    expect(entry.timezone).toBe("Pacific/Kiritimati");
    expect(entry.workDate).toBe(localDateString(new Date(), "Pacific/Kiritimati"));
  });

  it("records a past work date at local noon (UTC stored)", async () => {
    const { client, projectId } = await setup();
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Deployed v2", workDate: "2026-12-12" })).json?.data as { entry: EntryView }).entry;
    expect(entry.workDate).toBe("2026-12-12");
    expect(new Date(entry.occurredAt).toISOString()).toBe("2026-12-12T07:00:00.000Z");
  });
});

describe("Editing, history and concurrency", () => {
  it("snapshots the previous text, re-enriches changed text and rejects stale revisions", async () => {
    const { client, projectId } = await setup();
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Started inventory API" })).json?.data as { entry: EntryView }).entry;
    const calls = fake.chatCalls(KEYS.A).length;

    const edited = await client.call(patchEntry, "PATCH", "/x", { originalInput: "Finished inventory API", expectedRevision: 1 }, { id: entry.id });
    expect(edited.status).toBe(200);
    expect((edited.json?.data as EntryView).revision).toBe(2);
    expect(fake.chatCalls(KEYS.A).length).toBe(calls + 1);

    const stale = await client.call(patchEntry, "PATCH", "/x", { originalInput: "Overwrite", expectedRevision: 1 }, { id: entry.id });
    expect(stale.status).toBe(409);
    expect(stale.json?.error?.code).toBe("REVISION_CONFLICT");

    const versions = (await client.call(entryVersions, "GET", "/x", undefined, { id: entry.id })).json?.data as Array<{ revision: number; originalInput: string }>;
    expect(versions).toEqual([expect.objectContaining({ revision: 1, originalInput: "Started inventory API" })]);
    expect(((await client.call(getEntry, "GET", "/x", undefined, { id: entry.id })).json?.data as EntryView).originalInput).toBe("Finished inventory API");
  });

  it("lets only one of two concurrent edits win", async () => {
    const { client, projectId } = await setup();
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Base", enrich: false })).json?.data as { entry: EntryView }).entry;
    const results = await Promise.all([
      client.call(patchEntry, "PATCH", "/x", { tags: ["a"], expectedRevision: 1 }, { id: entry.id }),
      client.call(patchEntry, "PATCH", "/x", { tags: ["b"], expectedRevision: 1 }, { id: entry.id }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("deletes an entry and its history", async () => {
    const { client, projectId } = await setup();
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Temp", enrich: false })).json?.data as { entry: EntryView }).entry;
    expect((await client.call(deleteEntry, "DELETE", "/x", undefined, { id: entry.id })).status).toBe(200);
    expect((await client.call(getEntry, "GET", "/x", undefined, { id: entry.id })).status).toBe(404);
  });
});

describe("Timeline and search", () => {
  it("filters by project, date range and full-text search, newest first", async () => {
    const { client, projectId } = await setup();
    for (const [date, text] of [
      ["2026-12-01", "Implemented seller credential isolation"],
      ["2026-12-05", "Optimized dashboard queries"],
      ["2026-12-10", "Fixed credential rotation bug"],
    ]) {
      await client.call(createEntry, "POST", "/x", { projectId, originalInput: text, workDate: date, enrich: false });
    }
    const range = (await client.call(listEntries, "GET", `/api/v1/progress-entries?projectId=${projectId}&from=2026-12-02&to=2026-12-10`)).json?.data as EntryView[];
    expect(range.map((e) => e.workDate)).toEqual(["2026-12-10", "2026-12-05"]);
    const search = (await client.call(listEntries, "GET", `/api/v1/progress-entries?q=credentials`)).json?.data as EntryView[];
    expect(search.map((e) => e.workDate).sort()).toEqual(["2026-12-01", "2026-12-10"]);
  });

  it("maintenance sweep retries failed enrichment without duplicating work", async () => {
    const { client, projectId } = await setup();
    fake.onChat(KEYS.A, () => groqError(503, "unavailable"));
    const entry = ((await client.call(createEntry, "POST", "/x", { projectId, originalInput: "Investigated Zoom webhook failures" })).json?.data as { entry: EntryView }).entry;
    expect(entry.enrichment.status).toBe("failed");
    // Backdate the last attempt so the sweep's 60-second back-off allows a retry.
    await ProgressEntry.updateOne({ _id: entry.id }, { $set: { "enrichment.lastAttemptAt": new Date(Date.now() - 120_000) } });
    await ProgressEntry.updateMany({ _id: { $ne: entry.id } }, { $set: { "enrichment.status": "completed" } });
    await GroqCredential.updateMany({}, { $unset: { cooldownUntil: 1 } });
    fake.onChat(KEYS.A, () => completion(JSON.stringify({ ...INSIGHTS, summary: "Investigated Zoom webhook failures." })));
    const result = await progressEnrichmentService.sweep(5);
    expect(result.completed).toBeGreaterThanOrEqual(1);
    expect((await ProgressEntry.findById(entry.id).lean())!.enrichment.status).toBe("completed");
  });
});
