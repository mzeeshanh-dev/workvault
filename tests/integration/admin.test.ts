/**
 * Super Admin console: access control, analytics, user management rules, metadata-only
 * guarantees, persisted logs, first-party page views and the ops assistant (Groq MOCKED).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { setupTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { FakeGroq, completion, toolCalls } from "../helpers/fake-groq";
import { Account, KEYS, addGroqKey, createAccount, createProjectFor, installFakeGroq } from "../helpers/fixtures";
import { GET as overview } from "@/app/api/v1/admin/overview/route";
import { GET as traffic } from "@/app/api/v1/admin/traffic/route";
import { GET as aiUsage } from "@/app/api/v1/admin/ai-usage/route";
import { GET as activity } from "@/app/api/v1/admin/activity/route";
import { GET as logs } from "@/app/api/v1/admin/logs/route";
import { GET as users } from "@/app/api/v1/admin/users/route";
import { GET as userDetail, PATCH as patchUser } from "@/app/api/v1/admin/users/[id]/route";
import { DELETE as revokeSessions } from "@/app/api/v1/admin/users/[id]/sessions/route";
import { POST as adminAsk } from "@/app/api/v1/admin/assistant/route";
import { POST as pageView } from "@/app/api/v1/telemetry/page-view/route";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { GET as me } from "@/app/api/v1/auth/me/route";
import { POST as createEntry } from "@/app/api/v1/progress-entries/route";
import { User } from "@/infrastructure/database/models/User";
import { PageView } from "@/infrastructure/database/models/PageView";
import { SystemLog } from "@/infrastructure/database/models/SystemLog";
import { logger } from "@/lib/logger";
import type { AdminOverview, AdminUserDetail } from "@/lib/api/types";

setupTestDatabase("admin");

let fake: FakeGroq;
let admin: Account;
let member: Account;
const SECRET_NOTE = "Top secret client roadmap: migrate billing to Stripe";

/** A fresh login so the session carries the role set directly in the database. */
async function relogin(account: Account): Promise<TestClient> {
  const client = new TestClient();
  const res = await client.call(login, "POST", "/x", { email: account.email, password: "password-1234" });
  if (res.status !== 200) throw new Error(`login failed ${res.status}`);
  return client;
}

beforeAll(async () => {
  fake = installFakeGroq(new FakeGroq());
  fake.onChat(KEYS.A, (call) => (call.body?.max_completion_tokens === 1 ? completion("OK") : completion(JSON.stringify({ summary: "Planned billing work." }))));
  admin = await createAccount({ name: "Ada Admin" });
  member = await createAccount({ name: "Mo Member" });
  await User.updateOne({ _id: admin.userId }, { $set: { systemRole: "SUPER_ADMIN" } });
  admin = { ...admin, client: await relogin(admin) };
  await addGroqKey(member, KEYS.A);
  const projectId = await createProjectFor(member, "Billing");
  await member.client.call(createEntry, "POST", "/x", { projectId, originalInput: SECRET_NOTE });
});
afterAll(() => vi.unstubAllGlobals());

const ADMIN_GETS = [
  [overview, "/x"],
  [traffic, "/x"],
  [aiUsage, "/x"],
  [activity, "/x"],
  [logs, "/x"],
  [users, "/x"],
] as const;

describe("Access control", () => {
  it("rejects every admin endpoint for regular users and signed-out visitors", async () => {
    const anonymous = new TestClient();
    for (const [handler, path] of ADMIN_GETS) {
      expect((await member.client.call(handler, "GET", path)).status).toBe(403);
      expect((await anonymous.call(handler, "GET", path)).status).toBe(401);
    }
    expect((await member.client.call(userDetail, "GET", "/x", undefined, { id: admin.userId.toString() })).status).toBe(403);
    expect((await member.client.call(patchUser, "PATCH", "/x", { systemRole: "SUPER_ADMIN" }, { id: member.userId.toString() })).status).toBe(403);
    expect((await member.client.call(adminAsk, "POST", "/x", { question: "list users" })).status).toBe(403);
  });
});

describe("Analytics", () => {
  it("returns real platform totals and zero-filled daily series", async () => {
    const res = await admin.client.call(overview, "GET", "/x?days=7");
    expect(res.status).toBe(200);
    const o = res.json?.data as AdminOverview;
    expect(o.totals.users).toBe(2);
    expect(o.totals.superAdmins).toBe(1);
    expect(o.totals.entries).toBe(1);
    expect(o.totals.projects).toBe(1);
    expect(o.series.signups).toHaveLength(7);
    expect(o.series.signups.reduce((n, p) => n + p.value, 0)).toBe(2);
    expect(o.totals.aiCalls).toBeGreaterThan(0);
    expect((await admin.client.call(overview, "GET", "/x?days=0")).status).toBe(400);
  });

  it("lists users with counts, and shows details as metadata only (never note content or keys)", async () => {
    const list = await admin.client.call(users, "GET", "/x?search=Mo");
    const rows = list.json?.data as Array<{ id: string; entries: number; projects: number }>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ entries: 1, projects: 1 });

    const detail = await admin.client.call(userDetail, "GET", "/x", undefined, { id: member.userId.toString() });
    expect(detail.status).toBe(200);
    const d = detail.json?.data as AdminUserDetail;
    expect(d.counts).toMatchObject({ entries: 1, projects: 1, groqKeys: 1 });
    expect(d.ai30d.calls).toBeGreaterThan(0);
    expect(detail.text).not.toContain("Stripe");
    expect(detail.text).not.toContain(KEYS.A);
    expect(detail.text).not.toContain("gsk_");
    const audit = await admin.client.call(activity, "GET", "/x");
    expect(audit.text).not.toContain("Stripe");
  });

  it("records failed sign-ins in the activity feed", async () => {
    await new TestClient().call(login, "POST", "/x", { email: member.email, password: "wrong-password-1" });
    const res = await admin.client.call(activity, "GET", "/x?action=USER_LOGIN_FAILED");
    const events = res.json?.data as Array<{ action: string; actorEmail: string; metadata: { attempts: number } }>;
    expect(events[0]).toMatchObject({ action: "USER_LOGIN_FAILED", actorEmail: member.email, metadata: { attempts: 1 } });
    expect((res.json as unknown as { actions: string[] }).actions).toContain("USER_REGISTERED");
  });

  it("persists server warnings and errors with secrets redacted", async () => {
    logger.error("Payment sync failed", { path: "/api/v1/sync", apiKey: "gsk_should_not_leak" }, new Error("boom"));
    await vi.waitFor(async () => expect(await SystemLog.countDocuments({ message: "Payment sync failed" })).toBe(1));
    const res = await admin.client.call(logs, "GET", "/x?level=error&q=Payment");
    const rows = res.json?.data as Array<{ message: string; path: string; errorMessage: string }>;
    expect(rows[0]).toMatchObject({ message: "Payment sync failed", path: "/api/v1/sync", errorMessage: "boom" });
    expect(res.text).not.toContain("gsk_should_not_leak");
    expect((res.json as unknown as { summary: { errors24h: number } }).summary.errors24h).toBeGreaterThanOrEqual(1);
  });
});

describe("User management rules", () => {
  it("cannot change its own role or status, nor demote the last Super Admin", async () => {
    const self = admin.userId.toString();
    expect((await admin.client.call(patchUser, "PATCH", "/x", { status: "suspended" }, { id: self })).status).toBe(403);
    expect((await admin.client.call(patchUser, "PATCH", "/x", { systemRole: "USER" }, { id: self })).status).toBe(403);
  });

  it("promotes, demotes (signing the user out) and signs users out everywhere", async () => {
    const target = await createAccount({ name: "Tara Target" });
    const id = target.userId.toString();
    expect((await admin.client.call(patchUser, "PATCH", "/x", { systemRole: "SUPER_ADMIN" }, { id })).status).toBe(200);
    expect((await User.findById(id).lean())!.systemRole).toBe("SUPER_ADMIN");

    // A second admin exists now, so demotion is allowed; the demoted user's sessions end.
    expect((await admin.client.call(patchUser, "PATCH", "/x", { systemRole: "USER" }, { id })).status).toBe(200);
    expect((await target.client.call(me, "GET", "/x")).status).toBe(401);

    const again = { ...target, client: await relogin(target) };
    const revoked = await admin.client.call(revokeSessions, "DELETE", "/x", undefined, { id });
    expect((revoked.json?.data as { revokedSessions: number }).revokedSessions).toBeGreaterThanOrEqual(1);
    expect((await again.client.call(me, "GET", "/x")).status).toBe(401);
    expect((await admin.client.call(revokeSessions, "DELETE", "/x", undefined, { id: "6b317e65422f1c9320434f82" })).status).toBe(404);
  });
});

describe("Page views", () => {
  it("stores normalised paths, takes the user from the verified token (never the body) and ignores API paths", async () => {
    const body = { path: "/progress/6b317e65422f1c9320434f82?q=secret", sessionId: "visit-12345678", referrer: "https://www.google.com/search?q=x", userId: admin.userId.toString() };
    const anon = await new TestClient().call(pageView, "POST", "/x", body);
    expect(anon.status).toBe(200);
    const signedIn = await member.client.call(pageView, "POST", "/x", { ...body, path: "/dashboard" });
    expect((signedIn.json?.data as { recorded: boolean }).recorded).toBe(true);
    const api = await member.client.call(pageView, "POST", "/x", { ...body, path: "/api/v1/auth/me" });
    expect((api.json?.data as { recorded: boolean }).recorded).toBe(false);

    const views = await PageView.find().sort({ createdAt: 1 }).lean();
    expect(views[0]).toMatchObject({ path: "/progress/:id", referrerHost: "www.google.com" });
    expect(views[0].userId).toBeUndefined();
    expect(views[1].userId?.toString()).toBe(member.userId.toString());
    expect(JSON.stringify(views)).not.toContain("secret");

    expect((await new TestClient().call(pageView, "POST", "/x", { path: "/x", sessionId: "bad id!" })).status).toBe(400);
    const t = await admin.client.call(traffic, "GET", "/x?days=7");
    expect((t.json?.data as { totals: { views: number } }).totals.views).toBe(2);
  });
});

describe("Ops assistant (MOCKED PROVIDER)", () => {
  it("answers from read-only analytics tools using the admin's own Groq key", async () => {
    await addGroqKey(admin, KEYS.B);
    let round = 0;
    fake.onChat(KEYS.B, (call) => {
      if (call.body?.max_completion_tokens === 1) return completion("OK");
      round++;
      if (round === 1) return toolCalls([{ name: "platform_overview", args: { days: 7 } }, { name: "find_users", args: { query: "Mo" } }]);
      const toolOutputs = (call.body?.messages ?? []).filter((m) => m.role === "tool").map((m) => String(m.content));
      expect(toolOutputs.join(" ")).toContain('"users":');
      expect(toolOutputs.join(" ")).toContain("Mo Member");
      expect(toolOutputs.join(" ")).not.toContain("Stripe");
      return completion("There are **4 users**; Mo Member signed up this week.");
    });
    const res = await admin.client.call(adminAsk, "POST", "/x", { question: "How many users are there?" });
    expect(res.status).toBe(200);
    expect(res.json?.data).toEqual({ answer: "There are **4 users**; Mo Member signed up this week.", toolsUsed: ["platform_overview", "find_users"] });
    // Only the admin's key was used for the assistant.
    expect(fake.chatCalls(KEYS.A).some((c) => c.body?.tools?.some((t) => t.function.name === "platform_overview"))).toBe(false);
  });
});
