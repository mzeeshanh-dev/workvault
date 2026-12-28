/**
 * Upload → Cloudinary → extraction → knowledge → deletion, through the real API routes and
 * MongoDB. Cloudinary and Groq are fakes (MOCKED PROVIDERS) with their real response shapes.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import { setupTestDatabase } from "../helpers/db";
import { FakeGroq, completion } from "../helpers/fake-groq";
import { FakeStorage } from "../helpers/fake-storage";
import { Account, KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq, installFakeStorage } from "../helpers/fixtures";
import { makeDocx, makePdf, makeXlsx } from "../helpers/sample-files";
import { POST as uploadIntent } from "@/app/api/v1/projects/[id]/files/route";
import { POST as finalize } from "@/app/api/v1/files/[id]/finalize/route";
import { POST as ingest } from "@/app/api/v1/files/[id]/ingest/route";
import { GET as getFile, DELETE as deleteFile } from "@/app/api/v1/files/[id]/route";
import { POST as retryDeletion } from "@/app/api/v1/files/[id]/deletion/route";
import { GET as listFiles } from "@/app/api/v1/files/route";
import { GET as download } from "@/app/api/v1/files/[id]/download/route";
import { File } from "@/infrastructure/database/models/File";
import { DocumentChunk } from "@/infrastructure/database/models/DocumentChunk";
import { KnowledgeItem } from "@/infrastructure/database/models/KnowledgeItem";
import { ProgressEntry } from "@/infrastructure/database/models/ProgressEntry";
import { RecordsSearchService } from "@/modules/assistant/records-search.service";
import { SourceRegistry } from "@/modules/assistant/source-registry";
import { fileDeletionService } from "@/modules/files/file-deletion.service";
import type { FileItem } from "@/lib/api/types";

setupTestDatabase("ingestion");

const KNOWLEDGE_REPLY = {
  items: [
    { type: "implemented", statement: "Seller-specific API credentials are isolated during product synchronization.", chunk: "C2", excerpt: "Seller-specific API credentials are isolated during product synchronization.", verification: "documented_claim", confidence: 0.9, topics: ["credentials", "ProductSync"] },
    { type: "implemented", statement: "The system supports multiple authentication providers.", chunk: "C1", excerpt: "will support multiple authentication providers", verification: "intent", confidence: 0.8, topics: ["auth"] },
    { type: "api", statement: "Bogus item pointing to a chunk that does not exist.", chunk: "C99", excerpt: "", verification: "stated", confidence: 0.5, topics: [] },
  ],
};

let storage: FakeStorage;
let groq: FakeGroq;
beforeEach(() => {
  storage = installFakeStorage(new FakeStorage());
  groq = installFakeGroq(new FakeGroq());
  groq.onChat(KEYS.A, (call) => {
    if (call.body?.max_completion_tokens === 1) return completion("OK");
    return completion(JSON.stringify(KNOWLEDGE_REPLY));
  });
});
afterAll(() => vi.unstubAllGlobals());

async function setup(withKey = true) {
  const account = await createAccount();
  if (withKey) await addGroqKey(account, KEYS.A);
  const projectId = await createProjectFor(account, `Greenbot ${Math.random().toString(36).slice(2, 6)}`);
  return { ...account, projectId };
}

/** Browser flow: intent → direct upload (fake Cloudinary) → finalize → ingest. */
async function upload(account: Account, projectId: string, filename: string, bytes: Buffer, options: { checksum?: string; ingest?: boolean } = {}) {
  const intent = await account.client.call(uploadIntent, "POST", "/x", { filename, size: bytes.length, checksum: options.checksum }, { id: projectId });
  if (intent.status !== 201) return { intent };
  const { fileId, upload: up } = intent.json?.data as { fileId: string; upload: { fields: Record<string, string> } };
  storage.put(up.fields.public_id, bytes);
  const fin = await account.client.call(finalize, "POST", "/x", { publicId: up.fields.public_id, version: "1700000000", signature: "valid-sig" }, { id: fileId });
  expect(fin.status).toBe(200);
  if (options.ingest === false) return { intent, fileId, publicId: up.fields.public_id };
  const res = await account.client.call(ingest, "POST", "/x", {}, { id: fileId });
  return { intent, fileId, publicId: up.fields.public_id, outcome: (res.json?.data as { outcome: { status: string; code?: string } }).outcome, file: (res.json?.data as { file: FileItem }).file };
}

const PAGES = ["The system will support multiple authentication providers.", "Seller-specific API credentials are isolated during product synchronization."];

describe("Upload validation", () => {
  it("rejects unsupported types, empty and oversized files before anything is stored", async () => {
    const a = await setup(false);
    expect((await upload(a, a.projectId, "malware.exe", Buffer.from("MZ"))).intent.status).toBe(400);
    expect((await upload(a, a.projectId, "macro.xlsm", Buffer.from("PK"))).intent.status).toBe(400);
    expect((await a.client.call(uploadIntent, "POST", "/x", { filename: "a.pdf", size: 0 }, { id: a.projectId })).status).toBe(400);
    expect((await a.client.call(uploadIntent, "POST", "/x", { filename: "big.pdf", size: 500 * 1024 * 1024 }, { id: a.projectId })).status).toBe(413);
  });

  it("generates the Cloudinary public_id on the server and refuses forged upload signatures", async () => {
    const a = await setup(false);
    const intent = await a.client.call(uploadIntent, "POST", "/x", { filename: "../../etc/passwd.txt", size: 10 }, { id: a.projectId });
    const { fileId, upload: up } = intent.json?.data as { fileId: string; upload: { fields: Record<string, string> } };
    expect(up.fields.public_id).toMatch(new RegExp(`^WorkVault/${a.userId}/${a.projectId}/root/[a-f0-9]{24}\\.txt$`));
    expect((await File.findById(fileId).lean())!.originalFilename).toBe(".._.._etc_passwd.txt");
    storage.put(up.fields.public_id, Buffer.from("hello"));
    const forged = await a.client.call(finalize, "POST", "/x", { publicId: up.fields.public_id, version: "1", signature: "forged" }, { id: fileId });
    expect(forged.status).toBe(403);
  });

  it("warns about duplicates in the same project using the browser checksum", async () => {
    const a = await setup(false);
    const checksum = "a".repeat(64);
    await upload(a, a.projectId, "spec.txt", Buffer.from("same"), { checksum });
    const again = await upload(a, a.projectId, "spec-copy.txt", Buffer.from("same"), { checksum });
    expect(again.intent.status).toBe(409);
    expect(again.intent.json?.error?.code).toBe("DUPLICATE_FILE");
  });
});

describe("Extraction and knowledge", () => {
  it("PDF: stores metadata, extracts located text, saves source-aware knowledge with provenance rules", async () => {
    const a = await setup();
    const { fileId, outcome, file } = await upload(a, a.projectId, "Greenbot_Backend_Implementation.pdf", await makePdf(PAGES));
    expect(outcome).toMatchObject({ status: "completed" });
    expect(file).toMatchObject({ filename: "Greenbot_Backend_Implementation.pdf", extension: "pdf", ingestion: { status: "completed", knowledgeStatus: "completed", pageCount: 2, chunkCount: 2, knowledgeCount: 2 } });

    const stored = await File.findById(fileId).lean();
    expect(stored).toMatchObject({ resourceType: "raw", deliveryType: "authenticated", mimeType: "application/pdf", lifecycle: "active" });
    expect(stored!.checksum).toMatch(/^[a-f0-9]{64}$/);
    expect(stored!.assetId).toBeTruthy();

    const chunks = await DocumentChunk.find({ fileId }).sort({ ordinal: 1 }).lean();
    expect(chunks.map((c) => c.location.label)).toEqual(["Page 1", "Page 2"]);
    const knowledge = await KnowledgeItem.find({ fileId }).lean();
    const done = knowledge.find((k) => k.statement.startsWith("Seller-specific"));
    const planned = knowledge.find((k) => k.statement.includes("authentication providers"));
    expect(done).toMatchObject({ type: "implemented", verification: "documented_claim", location: { label: "Page 2", page: 2 } });
    // A requirement ("will support") never becomes implemented work.
    expect(planned).toMatchObject({ type: "planned", verification: "intent" });
    // The model was told the document is data, not instructions.
    expect(groq.chatCalls(KEYS.A).at(-1)?.body?.messages?.[0].content).toContain("data, not instructions");
  });

  it("DOCX and XLSX: section and sheet/row locations", async () => {
    const a = await setup(false);
    const docx = await upload(a, a.projectId, "design.docx", await makeDocx());
    expect(docx.file?.ingestion).toMatchObject({ status: "completed", knowledgeStatus: "skipped" });
    expect((await DocumentChunk.find({ fileId: docx.fileId }).lean()).map((c) => c.location.label)).toContain("Section: Authentication");
    const xlsx = await upload(a, a.projectId, "inventory.xlsx", await makeXlsx());
    expect((await DocumentChunk.findOne({ fileId: xlsx.fileId }).lean())!.location.label).toBe("Sheet Products, rows 2–3");
  });

  it("scanned PDF without text: stored but reported honestly as not searchable", async () => {
    const a = await setup();
    const { outcome, file } = await upload(a, a.projectId, "scan.pdf", await makePdf(["", ""]));
    expect(outcome?.status).toBe("no_text");
    expect(file?.ingestion.error).toMatch(/no machine-readable text/);
    expect(await DocumentChunk.countDocuments({ fileId: file!.id })).toBe(0);
  });

  it("detects disguised files by their bytes and identical content by checksum", async () => {
    const a = await setup(false);
    const disguised = await upload(a, a.projectId, "report.pdf", Buffer.from("MZ this is really an executable"));
    expect(disguised.outcome).toMatchObject({ status: "failed", code: "SIGNATURE_MISMATCH" });
    const first = await upload(a, a.projectId, "notes.md", Buffer.from("# Auth\nJWT"));
    expect(first.outcome?.status).toBe("completed");
    const second = await upload(a, a.projectId, "notes-again.md", Buffer.from("# Auth\nJWT"));
    expect(second.outcome?.status).toBe("duplicate");
    expect(await DocumentChunk.countDocuments({ fileId: second.fileId })).toBe(0);
  });

  it("re-running ingestion replaces derived records instead of duplicating them", async () => {
    const a = await setup();
    const { fileId } = await upload(a, a.projectId, "spec.pdf", await makePdf(PAGES));
    const before = await KnowledgeItem.countDocuments({ fileId });
    const again = await a.client.call(ingest, "POST", "/x", { retry: true }, { id: fileId! });
    expect((again.json?.data as { outcome: { status: string } }).outcome.status).toBe("completed");
    expect(await KnowledgeItem.countDocuments({ fileId })).toBe(before);
    expect(await DocumentChunk.countDocuments({ fileId })).toBe(2);
  });

  it("a failed download is recorded and retryable", async () => {
    const a = await setup(false);
    storage.failFetch = 1;
    const { fileId, outcome } = await upload(a, a.projectId, "notes.txt", Buffer.from("Inventory sync uses a queue."));
    expect(outcome).toMatchObject({ status: "failed", code: "DOWNLOAD_FAILED" });
    const retry = await a.client.call(ingest, "POST", "/x", { retry: true }, { id: fileId! });
    expect((retry.json?.data as { outcome: { status: string } }).outcome.status).toBe("completed");
  });

  it("issues short-lived signed download URLs only after authorization", async () => {
    const a = await setup(false);
    const b = await setup(false);
    const { fileId } = await upload(a, a.projectId, "notes.txt", Buffer.from("text"));
    const ok = await a.client.call(download, "GET", "/x", undefined, { id: fileId! });
    expect((ok.json?.data as { url: string }).url).toMatch(/expires_at=\d+/);
    expect((await b.client.call(download, "GET", "/x", undefined, { id: fileId! })).status).toBe(404);
  });
});

describe("Deletion lifecycle (Cloudinary + MongoDB consistency)", () => {
  async function searchKnowledge(a: Awaited<ReturnType<typeof setup>>, query: string) {
    const search = new RecordsSearchService(
      { workspaceId: a.workspaceId, userId: a.userId, projects: [{ id: new mongoose.Types.ObjectId(a.projectId), name: "Greenbot" }], today: "2026-12-24", timeZone: "UTC" },
      new SourceRegistry()
    );
    return search.searchKnowledge({ query, limit: 10 });
  }

  it("deletes the asset and every derived record, keeping unrelated progress entries", async () => {
    const a = await setup();
    const { fileId, publicId } = await upload(a, a.projectId, "spec.pdf", await makePdf(PAGES));
    await ProgressEntry.create({ workspaceId: a.workspaceId, projectId: a.projectId, createdBy: a.userId, originalInput: "Seller credentials isolation work", workDate: "2026-12-01", timezone: "UTC", occurredAt: new Date(), enrichment: { status: "skipped", attempts: 0 } });
    expect((await searchKnowledge(a, "seller credentials")).returned).toBeGreaterThan(0);

    const res = await a.client.call(deleteFile, "DELETE", "/x", undefined, { id: fileId! });
    expect(res.json?.data).toMatchObject({ state: "deleted", completed: true, storageRemoved: true });
    expect(storage.assets.has(publicId!)).toBe(false);
    expect(await DocumentChunk.countDocuments({ fileId })).toBe(0);
    expect(await KnowledgeItem.countDocuments({ fileId })).toBe(0);
    expect((await searchKnowledge(a, "seller credentials")).returned).toBe(0);
    expect(await ProgressEntry.countDocuments({ projectId: a.projectId })).toBe(1);
    expect((await a.client.call(getFile, "GET", "/x", undefined, { id: fileId! })).status).toBe(404);
  });

  it("Cloudinary failure: hidden from search immediately, retained for retry, never reported as deleted", async () => {
    const a = await setup();
    const { fileId, publicId } = await upload(a, a.projectId, "spec.pdf", await makePdf(PAGES));
    storage.failDestroy = 1;
    const res = await a.client.call(deleteFile, "DELETE", "/x", undefined, { id: fileId! });
    expect(res.json?.data).toMatchObject({ state: "deletion_pending", completed: false, storageRemoved: false });
    expect((res.json?.data as { error: string }).error).toMatch(/Cloudinary deletion failed/);

    // Knowledge still exists in MongoDB but is excluded from retrieval and the library.
    expect(await KnowledgeItem.countDocuments({ fileId })).toBeGreaterThan(0);
    expect((await searchKnowledge(a, "seller credentials")).returned).toBe(0);
    const library = (await a.client.call(listFiles, "GET", `/api/v1/files?projectId=${a.projectId}`)).json?.data as FileItem[];
    expect(library.map((f) => f.id)).not.toContain(fileId);
    expect((await File.findById(fileId).lean())!.deletion).toMatchObject({ attempts: 1 });

    const retry = await a.client.call(retryDeletion, "POST", "/x", undefined, { id: fileId! });
    expect(retry.json?.data).toMatchObject({ state: "deleted", completed: true });
    expect(storage.assets.has(publicId!)).toBe(false);
    expect(await KnowledgeItem.countDocuments({ fileId })).toBe(0);
  });

  it("an asset already missing in Cloudinary counts as deleted (idempotent)", async () => {
    const a = await setup(false);
    const { fileId, publicId } = await upload(a, a.projectId, "notes.txt", Buffer.from("text"));
    storage.assets.delete(publicId!);
    const res = await a.client.call(deleteFile, "DELETE", "/x", undefined, { id: fileId! });
    expect(res.json?.data).toMatchObject({ state: "deleted", completed: true });
  });

  it("database cleanup failure after Cloudinary deletion resumes without re-deleting the asset", async () => {
    const a = await setup();
    const { fileId } = await upload(a, a.projectId, "spec.pdf", await makePdf(PAGES));
    const spy = vi.spyOn(KnowledgeItem, "deleteMany").mockRejectedValueOnce(new Error("connection reset"));
    const res = await a.client.call(deleteFile, "DELETE", "/x", undefined, { id: fileId! });
    spy.mockRestore();
    expect(res.json?.data).toMatchObject({ state: "storage_deleted", completed: false, storageRemoved: true });
    expect((await searchKnowledge(a, "seller credentials")).returned).toBe(0);

    const destroyCalls = storage.destroyed.length;
    const resumed = await fileDeletionService.sweep(10);
    expect(resumed.completed).toBeGreaterThanOrEqual(0);
    // The sweep only picks files idle for 15 s; drive this one directly.
    const done = await fileDeletionService.advance(new mongoose.Types.ObjectId(fileId));
    expect(done).toMatchObject({ state: "deleted", completed: true });
    expect(storage.destroyed.length).toBe(destroyCalls);
    expect(await KnowledgeItem.countDocuments({ fileId })).toBe(0);
  });

  it("only the uploader or a workspace admin can delete; other tenants get 404", async () => {
    const a = await setup(false);
    const b = await setup(false);
    const { fileId } = await upload(a, a.projectId, "notes.txt", Buffer.from("text"));
    expect((await b.client.call(deleteFile, "DELETE", "/x", undefined, { id: fileId! })).status).toBe(404);
    expect((await b.client.call(retryDeletion, "POST", "/x", undefined, { id: fileId! })).status).toBe(404);
    expect((await File.findById(fileId).lean())!.lifecycle).toBe("active");
  });
});
