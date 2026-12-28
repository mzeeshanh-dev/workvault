/**
 * Super Admin vs normal user: the roles are separate, enforced on the server on every request,
 * and neither can reach the other's data. Real API routes + MongoDB.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { setupTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { Account, createAccount, createProjectFor } from "../helpers/fixtures";
import { GET as overview } from "@/app/api/v1/admin/overview/route";
import { GET as adminUsers } from "@/app/api/v1/admin/users/route";
import { PATCH as patchUser } from "@/app/api/v1/admin/users/[id]/route";
import { GET as me, PATCH as patchMe } from "@/app/api/v1/auth/me/route";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { GET as listProjects } from "@/app/api/v1/projects/route";
import { GET as getProject, PATCH as patchProject } from "@/app/api/v1/projects/[id]/route";
import { GET as listEntries, POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { PATCH as patchEntry } from "@/app/api/v1/progress-entries/[id]/route";
import { POST as switchWorkspace } from "@/app/api/v1/workspaces/switch/route";
import { User } from "@/infrastructure/database/models/User";
import { homePathFor, isAllowedFor } from "@/lib/auth/areas";

setupTestDatabase("roles");

let admin: Account;
let alice: Account;
let aliceProject: string;
let aliceEntry: string;

async function relogin(account: Account): Promise<TestClient> {
  const client = new TestClient();
  const res = await client.call(login, "POST", "/x", { email: account.email, password: "password-1234" });
  if (res.status !== 200) throw new Error(`login ${res.status}`);
  return client;
}

beforeAll(async () => {
  admin = await createAccount({ name: "Platform Admin" });
  await User.updateOne({ _id: admin.userId }, { $set: { systemRole: "SUPER_ADMIN" } });
  admin = { ...admin, client: await relogin(admin) };
  alice = await createAccount({ name: "Alice" });
  aliceProject = await createProjectFor(alice, "Alice Private Project");
  const e = await alice.client.call(createEntry, "POST", "/x", { projectId: aliceProject, originalInput: "Alice private note", enrich: false });
  aliceEntry = (e.json?.data as { entry: { id: string } }).entry.id;
});

describe("Roles are separate", () => {
  it("new sign-ups are always normal users, whatever the request claims", async () => {
    const client = new TestClient();
    const email = `sneaky-${Date.now()}@example.com`;
    const res = await client.call(register, "POST", "/x", { name: "Sneaky", email, password: "password-1234", systemRole: "SUPER_ADMIN", role: "SUPER_ADMIN" });
    expect(res.status).toBe(201);
    expect((await User.findOne({ email }).lean())!.systemRole).toBe("USER");
    expect((await client.call(overview, "GET", "/x")).status).toBe(403);
  });

  it("a user cannot grant themselves admin through their profile", async () => {
    await alice.client.call(patchMe, "PATCH", "/x", { name: "Alice", systemRole: "SUPER_ADMIN" });
    expect((await User.findById(alice.userId).lean())!.systemRole).toBe("USER");
    expect((await alice.client.call(patchUser, "PATCH", "/x", { systemRole: "SUPER_ADMIN" }, { id: alice.userId.toString() })).status).toBe(403);
  });

  it("/auth/me reports the role the UI uses to choose the area", async () => {
    const a = (await admin.client.call(me, "GET", "/x")).json?.data as { user: { systemRole: string } };
    const u = (await alice.client.call(me, "GET", "/x")).json?.data as { user: { systemRole: string } };
    expect(a.user.systemRole).toBe("SUPER_ADMIN");
    expect(u.user.systemRole).toBe("USER");
  });

  it("the role is re-read from the database on every request (no stale admin access)", async () => {
    const bob = await createAccount({ name: "Bob" });
    expect((await bob.client.call(adminUsers, "GET", "/x")).status).toBe(403);
    await User.updateOne({ _id: bob.userId }, { $set: { systemRole: "SUPER_ADMIN" } });
    expect((await bob.client.call(adminUsers, "GET", "/x")).status).toBe(200);
    await User.updateOne({ _id: bob.userId }, { $set: { systemRole: "USER" } });
    // Same session, same access token: access is gone immediately.
    expect((await bob.client.call(adminUsers, "GET", "/x")).status).toBe(403);
  });
});

describe("Super Admin cannot read or change users' workspace data", () => {
  it("sees only metadata in the console, never the user's records", async () => {
    const res = await admin.client.call(adminUsers, "GET", "/x?search=Alice");
    expect(res.status).toBe(200);
    expect(res.text).not.toContain("Alice private note");
    expect(res.text).not.toContain("Alice Private Project");
  });

  it("gets 404/403 on another user's projects, entries and workspace", async () => {
    expect((await admin.client.call(getProject, "GET", "/x", undefined, { id: aliceProject })).status).toBe(404);
    expect((await admin.client.call(patchProject, "PATCH", "/x", { name: "hijacked" }, { id: aliceProject })).status).toBe(404);
    expect((await admin.client.call(patchEntry, "PATCH", "/x", { originalInput: "hijacked", expectedRevision: 1 }, { id: aliceEntry })).status).toBe(404);
    const projects = (await admin.client.call(listProjects, "GET", "/x")).json?.data as unknown[];
    expect(projects).toHaveLength(0);
    const entries = await admin.client.call(listEntries, "GET", "/x?q=private");
    expect(entries.text).not.toContain("Alice private note");
    expect((await admin.client.call(switchWorkspace, "POST", "/x", { workspaceId: alice.workspaceId.toString() })).status).toBeGreaterThanOrEqual(403);
    expect((await admin.client.call(createEntry, "POST", "/x", { projectId: aliceProject, originalInput: "admin wrote this" })).status).toBe(404);
  });

  it("normal users keep full access to their own data", async () => {
    expect((await alice.client.call(getProject, "GET", "/x", undefined, { id: aliceProject })).status).toBe(200);
    expect((await alice.client.call(listEntries, "GET", "/x")).text).toContain("Alice private note");
  });
});

describe("UI areas", () => {
  it("send each role to its own area", () => {
    expect(homePathFor("SUPER_ADMIN")).toBe("/admin");
    expect(homePathFor("USER")).toBe("/dashboard");
    expect(isAllowedFor("SUPER_ADMIN", "/admin")).toBe(true);
    expect(isAllowedFor("SUPER_ADMIN", "/settings")).toBe(true);
    for (const p of ["/dashboard", "/progress", "/projects/abc", "/reports", "/assistant"]) expect(isAllowedFor("SUPER_ADMIN", p)).toBe(false);
    expect(isAllowedFor("USER", "/admin")).toBe(false);
    expect(isAllowedFor("USER", "/admin/x")).toBe(false);
    expect(isAllowedFor("USER", "/dashboard")).toBe(true);
    expect(isAllowedFor("USER", "/administration-notes")).toBe(true);
  });
});
