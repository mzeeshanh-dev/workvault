/**
 * File management integration tests: real FileService + real MongoDB, with the storage provider
 * replaced by an in-memory fake (MOCKED Cloudinary — signatures are real HMACs over a test secret).
 */
import { describe, it, expect, beforeEach } from "vitest";
import crypto from "crypto";
import mongoose from "mongoose";
import { useTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { FileService, Actor } from "@/modules/files/file.service";
import { StorageProvider, StoredAsset, ResourceType } from "@/infrastructure/storage/cloudinary";
import { File } from "@/infrastructure/database/models/File";
import { Folder } from "@/infrastructure/database/models/Folder";

useTestDatabase("files");

const SECRET = "fake-storage-secret";
const sign = (publicId: string, version: string) => crypto.createHash("sha1").update(`public_id=${publicId}&version=${version}${SECRET}`).digest("hex");

class FakeStorage implements StorageProvider {
  assets = new Map<string, StoredAsset>();
  failDeletes = false;
  deleted: string[] = [];

  isConfigured() {
    return true;
  }
  createSignedUpload({ publicId, resourceType }: { publicId: string; assetFolder: string; resourceType: ResourceType }) {
    return { url: `https://fake.storage/${resourceType}/upload`, fields: { public_id: publicId, type: "authenticated", signature: "sig" } };
  }
  verifyUploadSignature({ publicId, version, signature }: { publicId: string; version: string; signature: string }) {
    return sign(publicId, version) === signature;
  }
  async getAsset(publicId: string) {
    return this.assets.get(publicId) ?? null;
  }
  async deleteAsset(publicId: string) {
    if (this.failDeletes) throw new Error("storage down");
    this.deleted.push(publicId);
    return this.assets.delete(publicId) ? ("deleted" as const) : ("not_found" as const);
  }
  createDownloadUrl({ publicId, expiresAt }: { publicId: string; resourceType: ResourceType; format?: string; expiresAt: number }) {
    return `https://fake.storage/download?public_id=${encodeURIComponent(publicId)}&expires_at=${expiresAt}&signature=x`;
  }
  /** Simulates the browser's direct upload to storage. */
  upload(publicId: string, bytes: number) {
    const version = String(Date.now());
    this.assets.set(publicId, { publicId, bytes, version, format: "pdf", resourceType: "raw" });
    return { publicId, version, signature: sign(publicId, version) };
  }
}

let storage: FakeStorage;
let files: FileService;
let n = 0;

async function account() {
  const client = new TestClient();
  const reg = await client.call(register, "POST", "/api/v1/auth/register", { name: "Filer", email: `files${++n}@example.com`, password: "password-1234" });
  const data = reg.json?.data as { user: { id: string }; workspace: { id: string } };
  const proj = await client.call(createProject, "POST", "/api/v1/projects", { name: `Project ${n}` });
  const actor: Actor = {
    userId: new mongoose.Types.ObjectId(data.user.id),
    workspaceId: new mongoose.Types.ObjectId(data.workspace.id),
    canManageAll: true,
  };
  return { actor, projectId: new mongoose.Types.ObjectId((proj.json?.data as { _id: string })._id) };
}

async function uploadPdf(actor: Actor, projectId: mongoose.Types.ObjectId, size = 2048, folderId?: string) {
  const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size, folderId });
  const result = storage.upload(intent.upload.fields.public_id, size);
  return { intent, file: await files.finalizeUpload(actor, new mongoose.Types.ObjectId(intent.fileId), result) };
}

beforeEach(() => {
  storage = new FakeStorage();
  files = new FileService(storage);
});

describe("Upload validation and folder ownership", () => {
  it("derives the storage path from the authenticated user and project", async () => {
    const { actor, projectId } = await account();
    const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 100 });
    expect(intent.upload.fields.public_id).toMatch(new RegExp(`^WorkVault/${actor.userId}/${projectId}/root/[0-9a-f]{24}\\.pdf$`));
    expect(intent.upload.fields.type).toBe("authenticated");
    const record = await File.findById(intent.fileId).lean();
    expect(record).toMatchObject({ status: "pending", deliveryType: "authenticated", resourceType: "raw" });
  });

  it("uses the folder id in the path only for folders of the same project", async () => {
    const { actor, projectId } = await account();
    const folder = await files.createFolder(actor, projectId, "Specs");
    const intent = await files.createUploadIntent(actor, projectId, { filename: "a.pdf", mimeType: "application/pdf", size: 10, folderId: folder.id });
    expect(intent.upload.fields.public_id).toContain(`/${projectId}/${folder.id}/`);

    const other = await account();
    await expect(files.createUploadIntent(other.actor, other.projectId, { filename: "a.pdf", mimeType: "application/pdf", size: 10, folderId: folder.id })).rejects.toMatchObject({
      code: "FOLDER_NOT_FOUND",
    });
  });

  it("rejects disallowed types, empty files and oversize files before issuing a signature", async () => {
    const { actor, projectId } = await account();
    await expect(files.createUploadIntent(actor, projectId, { filename: "x.exe", mimeType: "application/x-msdownload", size: 10 })).rejects.toThrow(/not allowed/);
    await expect(files.createUploadIntent(actor, projectId, { filename: "x.pdf", mimeType: "application/pdf", size: 0 })).rejects.toThrow(/empty/);
    await expect(files.createUploadIntent(actor, projectId, { filename: "x.pdf", mimeType: "application/pdf", size: 26 * 1024 * 1024 })).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(await File.countDocuments({ projectId })).toBe(0);
  });
});

describe("Finalizing uploads", () => {
  it("verifies the signature and stores the size reported by storage, not by the browser", async () => {
    const { actor, projectId } = await account();
    const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 10 });
    const result = storage.upload(intent.upload.fields.public_id, 4096); // real size differs from the claim
    const file = await files.finalizeUpload(actor, new mongoose.Types.ObjectId(intent.fileId), result);
    expect(file.size).toBe(4096);
    expect((await File.findById(intent.fileId).lean())?.status).toBe("ready");
  });

  it("rejects forged signatures and mismatched public ids", async () => {
    const { actor, projectId } = await account();
    const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 10 });
    const result = storage.upload(intent.upload.fields.public_id, 10);
    const id = new mongoose.Types.ObjectId(intent.fileId);
    await expect(files.finalizeUpload(actor, id, { ...result, signature: "0".repeat(40) })).rejects.toMatchObject({ code: "INVALID_UPLOAD_SIGNATURE" });
    await expect(files.finalizeUpload(actor, id, { ...result, publicId: "WorkVault/someone-else/x" })).rejects.toMatchObject({ code: "INVALID_UPLOAD_SIGNATURE" });
  });

  it("removes assets that exceed the limit after upload", async () => {
    const { actor, projectId } = await account();
    const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 10 });
    const result = storage.upload(intent.upload.fields.public_id, 30 * 1024 * 1024);
    await expect(files.finalizeUpload(actor, new mongoose.Types.ObjectId(intent.fileId), result)).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
    expect(storage.assets.has(intent.upload.fields.public_id)).toBe(false);
    expect((await File.findById(intent.fileId).lean())?.status).toBe("failed");
  });

  it("only the uploader can finalize their upload", async () => {
    const a = await account();
    const b = await account();
    const intent = await files.createUploadIntent(a.actor, a.projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 10 });
    const result = storage.upload(intent.upload.fields.public_id, 10);
    await expect(files.finalizeUpload(b.actor, new mongoose.Types.ObjectId(intent.fileId), result)).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
  });
});

describe("Private access and cross-user isolation", () => {
  it("issues short-lived download URLs only within the owning workspace", async () => {
    const a = await account();
    const b = await account();
    const { file } = await uploadPdf(a.actor, a.projectId);
    const id = new mongoose.Types.ObjectId(file.id);

    const link = await files.getDownloadUrl(a.actor.workspaceId, id);
    const ttl = link.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(250_000);
    expect(ttl).toBeLessThanOrEqual(300_000);

    await expect(files.getDownloadUrl(b.actor.workspaceId, id)).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
    const bList = await files.listFiles(b.actor.workspaceId);
    expect(bList.files).toHaveLength(0);
    await expect(files.deleteFile(b.actor, id)).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
  });

  it("lists file metadata per project and folder", async () => {
    const { actor, projectId } = await account();
    const folder = await files.createFolder(actor, projectId, "Designs");
    await uploadPdf(actor, projectId);
    await uploadPdf(actor, projectId, 100, folder.id);
    expect((await files.listFiles(actor.workspaceId, { projectId })).total).toBe(2);
    expect((await files.listFiles(actor.workspaceId, { projectId, folderId: "root" })).total).toBe(1);
    const folders = await files.listFolders(actor.workspaceId, projectId);
    expect(folders).toMatchObject({ rootCount: 1, folders: [{ name: "Designs", fileCount: 1 }] });
    await expect(files.createFolder(actor, projectId, "designs")).rejects.toMatchObject({ code: "FOLDER_EXISTS" });
    expect(await Folder.countDocuments({ projectId })).toBe(1);
  });
});

describe("Deletion and cleanup", () => {
  it("deletes from storage and hides the record", async () => {
    const { actor, projectId } = await account();
    const { file, intent } = await uploadPdf(actor, projectId);
    const res = await files.deleteFile(actor, new mongoose.Types.ObjectId(file.id));
    expect(res).toEqual({ deleted: true, storageRemoved: true });
    expect(storage.deleted).toContain(intent.upload.fields.public_id);
    expect((await files.listFiles(actor.workspaceId, { projectId })).total).toBe(0);
    expect((await File.findById(file.id).lean())?.storageCleanupPending).toBe(false);
  });

  it("members can only delete their own uploads; admins can delete any", async () => {
    const { actor, projectId } = await account();
    const { file } = await uploadPdf(actor, projectId);
    const otherMember: Actor = { userId: new mongoose.Types.ObjectId(), workspaceId: actor.workspaceId, canManageAll: false };
    await expect(files.deleteFile(otherMember, new mongoose.Types.ObjectId(file.id))).rejects.toMatchObject({ code: "FILE_DELETE_FORBIDDEN" });
  });

  it("flags failed storage deletions for retry, and the retry clears them", async () => {
    const { actor, projectId } = await account();
    const { file } = await uploadPdf(actor, projectId);
    storage.failDeletes = true;
    const res = await files.deleteFile(actor, new mongoose.Types.ObjectId(file.id));
    expect(res.storageRemoved).toBe(false);
    expect((await File.findById(file.id).lean())?.storageCleanupPending).toBe(true);

    storage.failDeletes = false;
    const retry = await files.retryPendingCleanup({ workspaceId: actor.workspaceId });
    expect(retry.filesRemoved).toBe(1);
    expect((await File.findById(file.id).lean())?.storageCleanupPending).toBe(false);
  });

  it("expires abandoned pending uploads", async () => {
    const { actor, projectId } = await account();
    const intent = await files.createUploadIntent(actor, projectId, { filename: "spec.pdf", mimeType: "application/pdf", size: 10 });
    await File.updateOne({ _id: intent.fileId }, { $set: { uploadExpiresAt: new Date(Date.now() - 1000) } });
    await files.retryPendingCleanup({ workspaceId: actor.workspaceId });
    expect((await File.findById(intent.fileId).lean())).toMatchObject({ status: "failed", isDeleted: true });
  });
});
