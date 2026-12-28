import mongoose from "mongoose";
import { vi } from "vitest";
import { TestClient } from "./http";
import { FakeGroq } from "./fake-groq";
import { FakeStorage } from "./fake-storage";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { POST as addCredential } from "@/app/api/v1/groq/credentials/route";
import { cloudinaryStorage } from "@/infrastructure/storage/cloudinary";

type Id = mongoose.Types.ObjectId;

let counter = 0;

export interface Account {
  client: TestClient;
  userId: Id;
  workspaceId: Id;
  email: string;
}

/** Registers a new user through the real API (personal workspace included). */
export async function createAccount(options: { name?: string; timezone?: string } = {}): Promise<Account> {
  const client = new TestClient();
  const email = `user${++counter}-${Date.now()}@example.com`;
  const res = await client.call(register, "POST", "/api/v1/auth/register", {
    name: options.name ?? `User ${counter}`,
    email,
    password: "password-1234",
    ...(options.timezone ? { timezone: options.timezone } : {}),
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${res.text}`);
  const data = res.json?.data as { user: { id: string }; workspace: { id: string } };
  return { client, email, userId: new mongoose.Types.ObjectId(data.user.id), workspaceId: new mongoose.Types.ObjectId(data.workspace.id) };
}

export async function createProjectFor(account: Account, name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await account.client.call(createProject, "POST", "/api/v1/projects", { name, ...extra });
  if (res.status !== 201) throw new Error(`create project failed: ${res.status} ${res.text}`);
  return (res.json?.data as { _id: string })._id;
}

/** Adds a Groq key through the API (the fake Groq must be installed first). */
export async function addGroqKey(account: Account, apiKey: string, label = "Key") {
  const res = await account.client.call(addCredential, "POST", "/api/v1/groq/credentials", { label, apiKey });
  if (res.status !== 201) throw new Error(`add key failed: ${res.status} ${res.text}`);
  return (res.json?.data as { credential: { id: string } }).credential.id;
}

/**
 * Routes the application's Groq HTTP calls to a programmable fake (MOCKED PROVIDER):
 * the default GroqClient reads the global `fetch` at call time.
 */
export function installFakeGroq(fake = new FakeGroq()): FakeGroq {
  vi.stubGlobal("fetch", fake.fetch);
  return fake;
}

/** Swaps the Cloudinary adapter used by the singleton services for an in-memory fake. */
export function installFakeStorage(fake = new FakeStorage()): FakeStorage {
  const methods = ["isConfigured", "createSignedUpload", "verifyUploadSignature", "getAsset", "deleteAsset", "createDownloadUrl", "fetchAsset"] as const;
  for (const m of methods) {
    (cloudinaryStorage as unknown as Record<string, unknown>)[m] = (fake[m] as (...args: unknown[]) => unknown).bind(fake);
  }
  return fake;
}

export const KEYS = {
  A: "gsk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
  B: "gsk_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB",
  C: "gsk_CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC",
  D: "gsk_DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD",
  E: "gsk_EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE",
};
