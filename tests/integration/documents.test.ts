/**
 * Integration tests: projects, documents, autosave concurrency, versions and tenant isolation.
 * Real route handlers + real MongoDB.
 */
import { describe, it, expect, beforeAll } from "vitest";
import mongoose from "mongoose";
import { useTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { GET as listProjects, POST as createProject } from "@/app/api/v1/projects/route";
import { GET as getProject, PATCH as patchProject, DELETE as deleteProject } from "@/app/api/v1/projects/[id]/route";
import { GET as listProjectDocs } from "@/app/api/v1/projects/[id]/documents/route";
import { GET as listDocs, POST as createDoc } from "@/app/api/v1/documents/route";
import { GET as getDoc, PATCH as patchDoc, DELETE as archiveDoc } from "@/app/api/v1/documents/[id]/route";
import { GET as listVersions } from "@/app/api/v1/documents/[id]/versions/route";
import { GET as getVersion } from "@/app/api/v1/documents/[id]/versions/[version]/route";
import { POST as restoreVersion } from "@/app/api/v1/documents/[id]/versions/[version]/restore/route";
import { GET as exportDoc } from "@/app/api/v1/documents/[id]/export/route";
import { GET as dashboard } from "@/app/api/v1/dashboard/route";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { DocumentVersion } from "@/infrastructure/database/models/DocumentVersion";
import { WorkspaceMember } from "@/infrastructure/database/models/WorkspaceMember";

useTestDatabase("documents");

const paragraph = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

let n = 0;
async function user(name: string) {
  const client = new TestClient();
  const res = await client.call(register, "POST", "/api/v1/auth/register", { name, email: `${name.toLowerCase()}${++n}@example.com`, password: "password-1234" });
  return { client, data: res.json?.data as { user: { id: string }; workspace: { id: string } } };
}

async function project(client: TestClient, name = "Crop Monitoring") {
  const res = await client.call(createProject, "POST", "/api/v1/projects", { name, description: "Sensors" });
  expect(res.status).toBe(201);
  return (res.json?.data as { _id: string })._id;
}

async function doc(client: TestClient, projectId: string, title = "Architecture") {
  const res = await client.call(createDoc, "POST", "/api/v1/documents", { projectId, title, type: "architecture" });
  expect(res.status).toBe(201);
  return res.json?.data as { _id: string; revision: number };
}

const save = (client: TestClient, id: string, body: Record<string, unknown>) =>
  client.call(patchDoc, "PATCH", `/api/v1/documents/${id}`, body, { id });

describe("Projects", () => {
  it("creates, edits, archives and lists projects (archived hidden by default)", async () => {
    const { client } = await user("Alice");
    const id = await project(client);
    expect((await client.call(patchProject, "PATCH", `/api/v1/projects/${id}`, { description: "Updated" }, { id })).status).toBe(200);

    const detail = await client.call(getProject, "GET", `/api/v1/projects/${id}`, undefined, { id });
    expect((detail.json?.data as { description: string }).description).toBe("Updated");

    await client.call(patchProject, "PATCH", `/api/v1/projects/${id}`, { status: "archived" }, { id });
    const current = await client.call(listProjects, "GET", "/api/v1/projects");
    expect((current.json?.data as unknown[]).length).toBe(0);
    const all = await client.call(listProjects, "GET", "/api/v1/projects?status=all");
    expect((all.json?.data as unknown[]).length).toBe(1);
  });

  it("treats search input literally (no regex injection)", async () => {
    const { client } = await user("Regex");
    await project(client, "Alpha (v2)");
    const res = await client.call(listProjects, "GET", `/api/v1/projects?search=${encodeURIComponent("(v2)")}`);
    expect((res.json?.data as unknown[]).length).toBe(1);
    const bad = await client.call(listProjects, "GET", `/api/v1/projects?search=${encodeURIComponent("(((")}`);
    expect(bad.status).toBe(200);
  });
});

describe("Document persistence", () => {
  it("creates a document with an initial version and reopens it with identical JSON", async () => {
    const { client } = await user("Bob");
    const pid = await project(client);
    const created = await doc(client, pid);
    expect(created.revision).toBe(1);

    const content = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Overview" }] },
        { type: "paragraph", content: [{ type: "text", text: "Underlined", marks: [{ type: "underline" }] }] },
      ],
    };
    const res = await save(client, created._id, { expectedRevision: 1, content });
    expect(res.status).toBe(200);
    expect((res.json?.data as { revision: number }).revision).toBe(2);

    const reopened = await client.call(getDoc, "GET", `/api/v1/documents/${created._id}`, undefined, { id: created._id });
    const data = reopened.json?.data as { content: unknown; plainText: string; wordCount: number; revision: number };
    expect(data.content).toEqual(content);
    expect(data.plainText).toBe("Overview\nUnderlined");
    expect(data.wordCount).toBe(2);
    expect(data.revision).toBe(2);

    const raw = await ProjectDocument.findById(created._id).lean();
    expect(raw?.content).toEqual(content);
  });

  it("derives plainText server-side and ignores client-supplied plainText", async () => {
    const { client } = await user("Carol");
    const created = await doc(client, await project(client));
    await save(client, created._id, { expectedRevision: 1, content: paragraph("real text"), plainText: "forged" });
    const raw = await ProjectDocument.findById(created._id).lean();
    expect(raw?.plainText).toBe("real text");
  });

  it("rejects malformed content", async () => {
    const { client } = await user("Dan");
    const created = await doc(client, await project(client));
    const res = await save(client, created._id, { expectedRevision: 1, content: { type: "paragraph" } });
    expect(res.status).toBe(400);
  });

  it("rejects stale revisions with 409 and never overwrites newer content", async () => {
    const { client } = await user("Eve");
    const created = await doc(client, await project(client));

    expect((await save(client, created._id, { expectedRevision: 1, content: paragraph("tab A edit") })).status).toBe(200);
    const stale = await save(client, created._id, { expectedRevision: 1, content: paragraph("tab B stale edit") });
    expect(stale.status).toBe(409);
    expect(stale.json?.error?.code).toBe("REVISION_CONFLICT");
    expect((stale.json?.error?.details as { currentRevision: number }).currentRevision).toBe(2);

    const raw = await ProjectDocument.findById(created._id).lean();
    expect(raw?.plainText).toBe("tab A edit");
  });

  it("lets exactly one of several concurrent saves at the same revision win", async () => {
    const { client } = await user("Frank");
    const created = await doc(client, await project(client));
    const results = await Promise.all(
      [1, 2, 3, 4].map((i) => save(client, created._id, { expectedRevision: 1, content: paragraph(`writer ${i}`) }))
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await ProjectDocument.findById(created._id).lean())?.revision).toBe(2);
  });
});

describe("Versioning", () => {
  it("does not snapshot every autosave, snapshots manual saves, and dedupes identical content", async () => {
    const { client } = await user("Grace");
    const created = await doc(client, await project(client));
    // Pretend the creation snapshot is recent so autosaves are inside the checkpoint interval.
    let rev = 1;
    for (let i = 0; i < 6; i++) {
      const res = await save(client, created._id, { expectedRevision: rev, content: paragraph(`draft ${i}`) });
      rev = (res.json?.data as { revision: number }).revision;
    }
    expect(await DocumentVersion.countDocuments({ documentId: created._id })).toBe(1);

    await save(client, created._id, { expectedRevision: rev++, content: paragraph("final"), saveKind: "manual" });
    expect(await DocumentVersion.countDocuments({ documentId: created._id })).toBe(2);

    // Manual save with identical content → no duplicate snapshot.
    await save(client, created._id, { expectedRevision: rev++, content: paragraph("final"), saveKind: "manual" });
    expect(await DocumentVersion.countDocuments({ documentId: created._id })).toBe(2);
  });

  it("checkpoints an autosave once the interval has elapsed", async () => {
    const { client } = await user("Heidi");
    const created = await doc(client, await project(client));
    await ProjectDocument.updateOne({ _id: created._id }, { $set: { lastVersionAt: new Date(Date.now() - 11 * 60_000) } });
    await save(client, created._id, { expectedRevision: 1, content: paragraph("after ten minutes") });
    const versions = await DocumentVersion.find({ documentId: created._id }).sort({ versionNumber: 1 }).lean();
    expect(versions.map((v) => v.reason)).toEqual(["created", "checkpoint"]);
  });

  it("lists versions with metadata, returns a snapshot, and restores it (reversibly)", async () => {
    const { client } = await user("Ivan");
    const created = await doc(client, await project(client));
    await save(client, created._id, { expectedRevision: 1, title: "Spec v1", content: paragraph("version one"), saveKind: "manual" });
    await save(client, created._id, { expectedRevision: 2, content: paragraph("version two, unsaved snapshot") });

    const list = await client.call(listVersions, "GET", `/api/v1/documents/${created._id}/versions`, undefined, { id: created._id });
    const versions = list.json?.data as Array<{ versionNumber: number; reason: string; title: string; savedBy: { name: string } }>;
    expect(versions.map((v) => v.versionNumber)).toEqual([2, 1]);
    expect(versions[0]).toMatchObject({ reason: "manual", title: "Spec v1", savedBy: { name: "Ivan" } });

    const snap = await client.call(getVersion, "GET", "/x", undefined, { id: created._id, version: "2" });
    expect((snap.json?.data as { content: unknown }).content).toEqual(paragraph("version one"));

    const stale = await client.call(restoreVersion, "POST", "/x", { expectedRevision: 1 }, { id: created._id, version: "2" });
    expect(stale.status).toBe(409);

    const restored = await client.call(restoreVersion, "POST", "/x", { expectedRevision: 3 }, { id: created._id, version: "2" });
    expect(restored.status).toBe(200);
    const after = await ProjectDocument.findById(created._id).lean();
    expect(after?.plainText).toBe("version one");
    expect(after?.revision).toBe(4);

    const reasons = (await DocumentVersion.find({ documentId: created._id }).sort({ versionNumber: 1 }).lean()).map((v) => v.reason);
    expect(reasons).toEqual(["created", "manual", "before_restore", "restore"]);
  });
});

describe("Listing, filtering, archiving, export", () => {
  it("filters by status/type, searches text, paginates, and archives/unarchives", async () => {
    const { client } = await user("Judy");
    const pid = await project(client);
    const a = await doc(client, pid, "Meeting notes");
    await client.call(createDoc, "POST", "/api/v1/documents", { projectId: pid, title: "Decision log", type: "decision" });
    await save(client, a._id, { expectedRevision: 1, content: paragraph("kickoff with sensors team"), status: "published" });

    const byType = await client.call(listProjectDocs, "GET", `/api/v1/projects/${pid}/documents?type=decision`, undefined, { id: pid });
    expect((byType.json?.data as Array<{ title: string }>).map((d) => d.title)).toEqual(["Decision log"]);

    const search = await client.call(listDocs, "GET", "/api/v1/documents?search=sensors");
    expect((search.json?.data as Array<{ title: string }>).map((d) => d.title)).toEqual(["Meeting notes"]);

    const paged = await client.call(listDocs, "GET", "/api/v1/documents?limit=1&page=2");
    expect((paged.json as unknown as { pagination: { total: number; totalPages: number } }).pagination).toMatchObject({ total: 2, totalPages: 2 });

    expect((await client.call(archiveDoc, "DELETE", "/x", undefined, { id: a._id })).status).toBe(200);
    expect(((await client.call(listDocs, "GET", "/api/v1/documents")).json?.data as unknown[]).length).toBe(1);
    expect(((await client.call(listDocs, "GET", "/api/v1/documents?status=archived")).json?.data as unknown[]).length).toBe(1);

    const current = await ProjectDocument.findById(a._id).lean();
    await save(client, a._id, { expectedRevision: current!.revision, status: "draft" });
    expect(((await client.call(listDocs, "GET", "/api/v1/documents")).json?.data as unknown[]).length).toBe(2);
  });

  it("exports Markdown and DOCX", async () => {
    const { client } = await user("Ken");
    const created = await doc(client, await project(client), "Export Me");
    await save(client, created._id, { expectedRevision: 1, content: paragraph("exported body") });

    const md = await client.call(exportDoc, "GET", `/api/v1/documents/${created._id}/export?format=md`, undefined, { id: created._id });
    expect(md.status).toBe(200);
    expect(md.text).toContain("# Export Me");
    expect(md.text).toContain("exported body");
    expect(md.headers.get("content-disposition")).toContain("export-me.md");

    const docx = await client.call(exportDoc, "GET", `/api/v1/documents/${created._id}/export?format=docx`, undefined, { id: created._id });
    expect(docx.status).toBe(200);
    expect(docx.headers.get("content-type")).toContain("wordprocessingml");
    expect(docx.text.startsWith("PK")).toBe(true); // DOCX is a ZIP container
  });

  it("dashboard figures come from the database", async () => {
    const { client } = await user("Leo");
    const pid = await project(client);
    await doc(client, pid, "One");
    await doc(client, pid, "Two");
    const res = await client.call(dashboard, "GET", "/api/v1/dashboard");
    const data = res.json?.data as { projects: { active: number }; documents: { total: number; drafts: number }; recentDocuments: unknown[] };
    expect(data.projects.active).toBe(1);
    expect(data.documents.total).toBe(2);
    expect(data.documents.drafts).toBe(2);
    expect(data.recentDocuments).toHaveLength(2);
  });
});

describe("Tenant isolation (two separate accounts)", () => {
  let alice: Awaited<ReturnType<typeof user>>;
  let mallory: Awaited<ReturnType<typeof user>>;
  let alicePid: string;
  let aliceDoc: { _id: string };

  beforeAll(async () => {
    alice = await user("TenantA");
    mallory = await user("TenantB");
    alicePid = await project(alice.client, "Secret project");
    aliceDoc = await doc(alice.client, alicePid, "Secret doc");
  });

  it("B cannot read A's document or project by ID", async () => {
    expect((await mallory.client.call(getDoc, "GET", "/x", undefined, { id: aliceDoc._id })).status).toBe(404);
    expect((await mallory.client.call(getProject, "GET", "/x", undefined, { id: alicePid })).status).toBe(404);
    expect((await mallory.client.call(listProjectDocs, "GET", "/x", undefined, { id: alicePid })).status).toBe(404);
    expect((await mallory.client.call(listVersions, "GET", "/x", undefined, { id: aliceDoc._id })).status).toBe(404);
    expect((await mallory.client.call(exportDoc, "GET", "/x?format=md", undefined, { id: aliceDoc._id })).status).toBe(404);
  });

  it("B cannot edit, archive or restore A's document", async () => {
    expect((await save(mallory.client, aliceDoc._id, { expectedRevision: 1, content: paragraph("pwned") })).status).toBe(404);
    expect((await mallory.client.call(archiveDoc, "DELETE", "/x", undefined, { id: aliceDoc._id })).status).toBe(404);
    expect((await mallory.client.call(restoreVersion, "POST", "/x", { expectedRevision: 1 }, { id: aliceDoc._id, version: "1" })).status).toBe(404);
    const raw = await ProjectDocument.findById(aliceDoc._id).lean();
    expect(raw?.status).toBe("draft");
    expect(raw?.plainText).toBe("Secret doc"); // only the H1 title, untouched
  });

  it("B cannot create a document inside A's project with a manipulated projectId", async () => {
    const res = await mallory.client.call(createDoc, "POST", "/api/v1/documents", { projectId: alicePid, title: "Injected" });
    expect(res.status).toBe(404);
  });

  it("B cannot edit or delete A's project", async () => {
    expect((await mallory.client.call(patchProject, "PATCH", "/x", { name: "pwned" }, { id: alicePid })).status).toBe(404);
    expect((await mallory.client.call(deleteProject, "DELETE", "/x", undefined, { id: alicePid })).status).toBe(404);
  });

  it("B's lists never include A's records", async () => {
    const docs = await mallory.client.call(listDocs, "GET", "/api/v1/documents?status=all");
    expect(docs.json?.data).toEqual([]);
    const projects = await mallory.client.call(listProjects, "GET", "/api/v1/projects?status=all");
    expect(projects.json?.data).toEqual([]);
  });

  it("rejects malformed IDs with 400 rather than a server error", async () => {
    expect((await alice.client.call(getDoc, "GET", "/x", undefined, { id: "not-an-id" })).status).toBe(400);
    expect((await alice.client.call(getDoc, "GET", "/x", undefined, { id: new mongoose.Types.ObjectId().toString() })).status).toBe(404);
  });

  it("a VIEWER member can read but not write", async () => {
    await WorkspaceMember.create({ workspaceId: alice.data.workspace.id, userId: mallory.data.user.id, role: "VIEWER" });
    const { User } = await import("@/infrastructure/database/models/User");
    await User.updateOne({ _id: mallory.data.user.id }, { $set: { activeWorkspaceId: alice.data.workspace.id } });

    expect((await mallory.client.call(getDoc, "GET", "/x", undefined, { id: aliceDoc._id })).status).toBe(200);
    const write = await save(mallory.client, aliceDoc._id, { expectedRevision: 1, content: paragraph("viewer edit") });
    expect(write.status).toBe(403);
    expect((await mallory.client.call(createProject, "POST", "/api/v1/projects", { name: "x" })).status).toBe(403);
  });
});
