/**
 * Multi-user isolation through the real API: user B manipulates IDs belonging to user A on
 * every resource type. Every attempt must look like "not found" and change nothing.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { setupTestDatabase } from "../helpers/db";
import { FakeGroq, completion } from "../helpers/fake-groq";
import { FakeStorage } from "../helpers/fake-storage";
import { Account, KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq, installFakeStorage } from "../helpers/fixtures";
import { GET as getProject, PATCH as patchProject, DELETE as deleteProject } from "@/app/api/v1/projects/[id]/route";
import { GET as listProjects } from "@/app/api/v1/projects/route";
import { GET as listEntries, POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { GET as getEntry, PATCH as patchEntry, DELETE as deleteEntry } from "@/app/api/v1/progress-entries/[id]/route";
import { POST as enrichEntry } from "@/app/api/v1/progress-entries/[id]/enrich/route";
import { GET as entryVersions } from "@/app/api/v1/progress-entries/[id]/versions/route";
import { POST as uploadIntent } from "@/app/api/v1/projects/[id]/files/route";
import { POST as finalize } from "@/app/api/v1/files/[id]/finalize/route";
import { POST as ingest } from "@/app/api/v1/files/[id]/ingest/route";
import { GET as listFiles } from "@/app/api/v1/files/route";
import { GET as getFile, DELETE as deleteFile } from "@/app/api/v1/files/[id]/route";
import { GET as downloadFile } from "@/app/api/v1/files/[id]/download/route";
import { GET as report } from "@/app/api/v1/reports/route";
import { GET as contextExport } from "@/app/api/v1/projects/[id]/context-export/route";
import { GET as dashboard } from "@/app/api/v1/dashboard/route";
import { GET as listCredentials } from "@/app/api/v1/groq/credentials/route";
import { POST as testCredential } from "@/app/api/v1/groq/credentials/[id]/test/route";
import { File } from "@/infrastructure/database/models/File";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";

setupTestDatabase("isolation");

let storage: FakeStorage;
let alice: Account;
let mallory: Account;
let aliceProject: string;
let aliceEntry: string;
let aliceFile: string;
let aliceKey: string;

beforeAll(async () => {
  storage = installFakeStorage(new FakeStorage());
  const groq = installFakeGroq(new FakeGroq());
  groq.onChat(KEYS.A, () => completion(JSON.stringify({ summary: "Alice's secret work on the payments module." })));
  alice = await createAccount({ name: "Alice" });
  mallory = await createAccount({ name: "Mallory" });
  aliceKey = await addGroqKey(alice, KEYS.A);
  aliceProject = await createProjectFor(alice, "Alice Payments");
  await createProjectFor(mallory, "Mallory Project");

  const entry = await alice.client.call(createEntry, "POST", "/x", { projectId: aliceProject, originalInput: "Implemented the secret payments reconciliation" });
  aliceEntry = (entry.json?.data as { entry: { id: string } }).entry.id;

  const intent = await alice.client.call(uploadIntent, "POST", "/x", { filename: "secret.txt", size: 20 }, { id: aliceProject });
  const { fileId, upload } = intent.json?.data as { fileId: string; upload: { fields: Record<string, string> } };
  storage.put(upload.fields.public_id, Buffer.from("Payments ledger design"));
  await alice.client.call(finalize, "POST", "/x", { publicId: upload.fields.public_id, version: "1", signature: "valid" }, { id: fileId });
  await alice.client.call(ingest, "POST", "/x", {}, { id: fileId });
  aliceFile = fileId;
});
afterAll(() => vi.unstubAllGlobals());

describe("User B cannot reach user A's data by ID manipulation", () => {
  it("projects", async () => {
    expect((await mallory.client.call(getProject, "GET", "/x", undefined, { id: aliceProject })).status).toBe(404);
    expect((await mallory.client.call(patchProject, "PATCH", "/x", { name: "pwned" }, { id: aliceProject })).status).toBe(404);
    expect((await mallory.client.call(deleteProject, "DELETE", "/x", undefined, { id: aliceProject })).status).toBe(404);
    const list = (await mallory.client.call(listProjects, "GET", "/api/v1/projects")).json?.data as Array<{ name: string }>;
    expect(list.map((p) => p.name)).toEqual(["Mallory Project"]);
  });

  it("progress entries (read, list, edit, enrich, history, delete, create into A's project)", async () => {
    expect((await mallory.client.call(getEntry, "GET", "/x", undefined, { id: aliceEntry })).status).toBe(404);
    expect((await mallory.client.call(patchEntry, "PATCH", "/x", { originalInput: "pwned", expectedRevision: 1 }, { id: aliceEntry })).status).toBe(404);
    expect((await mallory.client.call(enrichEntry, "POST", "/x", { force: true }, { id: aliceEntry })).status).toBe(404);
    expect((await mallory.client.call(entryVersions, "GET", "/x", undefined, { id: aliceEntry })).status).toBe(404);
    expect((await mallory.client.call(deleteEntry, "DELETE", "/x", undefined, { id: aliceEntry })).status).toBe(404);
    expect((await mallory.client.call(createEntry, "POST", "/x", { projectId: aliceProject, originalInput: "inject" })).status).toBe(404);
    const list = await mallory.client.call(listEntries, "GET", `/api/v1/progress-entries?projectId=${aliceProject}&q=payments`);
    expect(list.json?.data).toEqual([]);
    expect((await ProgressEntry.findById(aliceEntry).lean())!.originalInput).toBe("Implemented the secret payments reconciliation");
  });

  it("uploaded documents (list, metadata, download, delete, upload into A's project, ingest)", async () => {
    const list = (await mallory.client.call(listFiles, "GET", `/api/v1/files?projectId=${aliceProject}`)).json?.data as unknown[];
    expect(list).toEqual([]);
    expect((await mallory.client.call(getFile, "GET", "/x", undefined, { id: aliceFile })).status).toBe(404);
    expect((await mallory.client.call(downloadFile, "GET", "/x", undefined, { id: aliceFile })).status).toBe(404);
    expect((await mallory.client.call(deleteFile, "DELETE", "/x", undefined, { id: aliceFile })).status).toBe(404);
    expect((await mallory.client.call(ingest, "POST", "/x", { retry: true }, { id: aliceFile })).status).toBe(404);
    expect((await mallory.client.call(uploadIntent, "POST", "/x", { filename: "x.txt", size: 3 }, { id: aliceProject })).status).toBe(404);
    expect((await File.findById(aliceFile).lean())!.lifecycle).toBe("active");
  });

  it("Groq keys", async () => {
    expect((await mallory.client.call(listCredentials, "GET", "/x")).json?.data).toEqual([]);
    expect((await mallory.client.call(testCredential, "POST", "/x", undefined, { id: aliceKey })).status).toBe(404);
  });

  it("reports, context export and dashboard", async () => {
    const r = await mallory.client.call(report, "GET", `/api/v1/reports?projectId=${aliceProject}&from=2026-01-01&to=2026-12-31&format=json`);
    expect(r.status).toBe(404);
    const all = await mallory.client.call(report, "GET", `/api/v1/reports?from=2020-01-01&to=2020-12-31&format=json`);
    expect(all.text).not.toContain("payments");
    expect((await mallory.client.call(contextExport, "GET", "/x", undefined, { id: aliceProject })).status).toBe(404);
    const dash = await mallory.client.call(dashboard, "GET", "/api/v1/dashboard");
    expect(dash.text).not.toMatch(/payments|secret/i);
  });

  it("malformed IDs are rejected with 400, not errors", async () => {
    expect((await mallory.client.call(getEntry, "GET", "/x", undefined, { id: "not-an-id" })).status).toBe(400);
    expect((await mallory.client.call(getFile, "GET", "/x", undefined, { id: "{$ne:null}" })).status).toBe(400);
  });

  it("unauthenticated requests are refused", async () => {
    const anon = new (alice.client.constructor as new () => typeof alice.client)();
    expect((await anon.call(listEntries, "GET", "/api/v1/progress-entries")).status).toBe(401);
    expect((await anon.call(getFile, "GET", "/x", undefined, { id: aliceFile })).status).toBe(401);
  });
});
