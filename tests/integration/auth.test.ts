/**
 * Integration tests: real route handlers + real MongoDB (local mongod). Nothing is mocked.
 */
import { describe, it, expect } from "vitest";
import * as jose from "jose";
import { setupTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { POST as login } from "@/app/api/v1/auth/login/route";
import { POST as refresh } from "@/app/api/v1/auth/refresh/route";
import { POST as logout } from "@/app/api/v1/auth/logout/route";
import { GET as me } from "@/app/api/v1/auth/me/route";
import { GET as listSessions } from "@/app/api/v1/auth/sessions/route";
import { DELETE as revokeSession } from "@/app/api/v1/auth/sessions/[id]/route";
import { POST as createProject } from "@/app/api/v1/projects/route";
import { PATCH as setUserStatus } from "@/app/api/v1/admin/users/[id]/route";
import { POST as switchWorkspace } from "@/app/api/v1/workspaces/switch/route";
import { Session } from "@/infrastructure/database/models/Session";
import { User } from "@/infrastructure/database/models/User";
import { hashRefreshToken } from "@/lib/security/tokens";
import { REFRESH_GRACE_SECONDS } from "@/modules/auth/auth.service";

setupTestDatabase("auth");

const PASSWORD = "correct-horse-battery-staple";
let counter = 0;

async function registered(name = "User") {
  const client = new TestClient();
  const email = `user${++counter}_${Date.now()}@example.com`;
  const res = await client.call(register, "POST", "/api/v1/auth/register", { name, email, password: PASSWORD });
  expect(res.status).toBe(201);
  return { client, email, data: res.json?.data as { user: { id: string }; workspace: { id: string } } };
}

describe("Registration and login", () => {
  it("registers, sets HttpOnly cookies with correct paths, and stores only a refresh-token hash", async () => {
    const client = new TestClient();
    const res = await client.call(register, "POST", "/api/v1/auth/register", { name: "Ada", email: "ada@example.com", password: PASSWORD });
    expect(res.status).toBe(201);

    const setCookies = res.headers.getSetCookie();
    const access = setCookies.find((c) => c.startsWith("wv_access_token="))!;
    const refreshCookie = setCookies.find((c) => c.startsWith("wv_refresh_token="))!;
    expect(access).toMatch(/HttpOnly/i);
    expect(access).toMatch(/SameSite=lax/i);
    expect(access).toMatch(/Max-Age=600/);
    expect(refreshCookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(refreshCookie).toMatch(/Max-Age=2592000/);

    const raw = client.cookie("wv_refresh_token")!;
    const session = await Session.findOne({}).lean();
    expect(session?.refreshTokenHash).toBe(hashRefreshToken(raw));
    expect(JSON.stringify(session)).not.toContain(raw);

    const user = await User.findOne({ email: "ada@example.com" }).lean();
    expect(user?.passwordHash.startsWith("$argon2id$")).toBe(true);
    expect(user?.systemRole).toBe("USER");
  });

  it("rejects invalid input and duplicate emails", async () => {
    const client = new TestClient();
    expect((await client.call(register, "POST", "/api/v1/auth/register", { name: "X", email: "not-an-email", password: PASSWORD })).status).toBe(400);
    expect((await client.call(register, "POST", "/api/v1/auth/register", { name: "X", email: "y@example.com", password: "short" })).status).toBe(400);
    const dup = await client.call(register, "POST", "/api/v1/auth/register", { name: "Ada", email: "ADA@example.com", password: PASSWORD });
    expect(dup.status).toBe(409);
  });

  it("logs in with correct credentials and rejects wrong passwords identically for unknown emails", async () => {
    const { email } = await registered();
    const client = new TestClient();
    const ok = await client.call(login, "POST", "/api/v1/auth/login", { email, password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(client.cookie("wv_access_token")).toBeTruthy();

    const wrong = await new TestClient().call(login, "POST", "/api/v1/auth/login", { email, password: "wrong-password!" });
    const unknown = await new TestClient().call(login, "POST", "/api/v1/auth/login", { email: "nobody@example.com", password: "wrong-password!" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.json?.error?.code).toBe(unknown.json?.error?.code);
  });

  it("locks the account after repeated failures", async () => {
    const { email } = await registered();
    for (let i = 0; i < 5; i++) {
      await new TestClient().call(login, "POST", "/api/v1/auth/login", { email, password: `bad-password-${i}` });
    }
    const locked = await new TestClient().call(login, "POST", "/api/v1/auth/login", { email, password: PASSWORD });
    expect(locked.status).toBe(403);
    expect(locked.json?.error?.code).toBe("ACCOUNT_LOCKED");
  });
});

describe("Protected routes and access tokens", () => {
  it("rejects unauthenticated requests", async () => {
    const res = await new TestClient().call(me, "GET", "/api/v1/auth/me");
    expect(res.status).toBe(401);
    expect(res.json?.error?.code).toBe("UNAUTHENTICATED");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("rejects an expired access token with TOKEN_EXPIRED", async () => {
    const { client, data } = await registered();
    const session = await Session.findOne({ userId: data.user.id }).lean();
    const expired = await new jose.SignJWT({ userId: data.user.id, sessionId: session!._id.toString(), role: "WORKSPACE_OWNER", email: "x" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(Math.floor(Date.now() / 1000) - 1200)
      .setIssuer("workvault")
      .setAudience("workvault-users")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 600)
      .sign(new TextEncoder().encode(process.env.ACCESS_TOKEN_SECRET));
    client.setCookie("wv_access_token", expired);
    const res = await client.call(me, "GET", "/api/v1/auth/me");
    expect(res.status).toBe(401);
    expect(res.json?.error?.code).toBe("TOKEN_EXPIRED");
  });

  it("rejects tokens signed with another secret", async () => {
    const forged = await new jose.SignJWT({ userId: "x", sessionId: "y" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer("workvault")
      .setAudience("workvault-users")
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode("attacker-secret-attacker-secret-attacker"));
    const client = new TestClient();
    client.setCookie("wv_access_token", forged);
    expect((await client.call(me, "GET", "/api/v1/auth/me")).status).toBe(401);
  });

  it("rejects cross-origin cookie-authenticated mutations (CSRF)", async () => {
    const { client } = await registered();
    const res = await client.call(createProject, "POST", "/api/v1/projects", { name: "X" }, {}, { origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(res.json?.error?.code).toBe("CSRF_REJECTED");
  });
});

describe("Refresh-token rotation", () => {
  it("rotates: new pair issued, old refresh token no longer current", async () => {
    const { client } = await registered();
    const before = client.cookie("wv_refresh_token")!;
    const res = await client.call(refresh, "POST", "/api/v1/auth/refresh");
    expect(res.status).toBe(200);
    const after = client.cookie("wv_refresh_token")!;
    expect(after).not.toBe(before);

    const session = await Session.findOne({ refreshTokenHash: hashRefreshToken(after) }).lean();
    expect(session?.prevRefreshTokenHash).toBe(hashRefreshToken(before));
    expect(session?.rotationCount).toBe(1);
    expect((await client.call(me, "GET", "/api/v1/auth/me")).status).toBe(200);
  });

  it("handles concurrent refreshes with the same token: exactly one rotation, all callers get the same new pair", async () => {
    const { client } = await registered();
    const token = client.cookie("wv_refresh_token")!;
    const clients = Array.from({ length: 5 }, () => {
      const c = new TestClient();
      c.setCookie("wv_refresh_token", token, "/api/v1/auth");
      return c;
    });

    const results = await Promise.all(clients.map((c) => c.call(refresh, "POST", "/api/v1/auth/refresh")));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);

    const newTokens = new Set(clients.map((c) => c.cookie("wv_refresh_token")));
    expect(newTokens.size).toBe(1);
    const session = await Session.findOne({ refreshTokenHash: hashRefreshToken([...newTokens][0]!) }).lean();
    expect(session?.rotationCount).toBe(1);
    expect(session?.isRevoked).toBe(false);
  });

  it("serves a duplicate (retried) refresh within the grace window without revoking", async () => {
    const { client } = await registered();
    const token = client.cookie("wv_refresh_token")!;
    const first = new TestClient();
    first.setCookie("wv_refresh_token", token, "/api/v1/auth");
    const second = new TestClient();
    second.setCookie("wv_refresh_token", token, "/api/v1/auth");

    expect((await first.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(200);
    expect((await second.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(200);
    expect(second.cookie("wv_refresh_token")).toBe(first.cookie("wv_refresh_token"));
  });

  it("detects reuse of a retired token after the grace window and revokes the session", async () => {
    const { client } = await registered();
    const stolen = client.cookie("wv_refresh_token")!;
    expect((await client.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(200);

    // Move the grace window into the past instead of sleeping.
    await Session.updateOne({ prevRefreshTokenHash: hashRefreshToken(stolen) }, { $set: { graceExpiresAt: new Date(Date.now() - 1000) } });
    expect(REFRESH_GRACE_SECONDS).toBeGreaterThan(0);

    const attacker = new TestClient();
    attacker.setCookie("wv_refresh_token", stolen, "/api/v1/auth");
    const res = await attacker.call(refresh, "POST", "/api/v1/auth/refresh");
    expect(res.status).toBe(401);
    expect(res.json?.error?.code).toBe("TOKEN_COMPROMISED");

    // The legitimate session is revoked too.
    expect((await client.call(me, "GET", "/api/v1/auth/me")).json?.error?.code).toBe("SESSION_REVOKED");
    expect((await client.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(401);
  });

  it("detects reuse of a token that is two or more rotations old", async () => {
    const { client } = await registered();
    const old = client.cookie("wv_refresh_token")!;
    await client.call(refresh, "POST", "/api/v1/auth/refresh");
    await Session.updateMany({}, { $set: { graceExpiresAt: new Date(Date.now() - 1000) } });
    await client.call(refresh, "POST", "/api/v1/auth/refresh");

    const attacker = new TestClient();
    attacker.setCookie("wv_refresh_token", old, "/api/v1/auth");
    const res = await attacker.call(refresh, "POST", "/api/v1/auth/refresh");
    expect(res.json?.error?.code).toBe("TOKEN_COMPROMISED");
  });

  it("rejects unknown refresh tokens and clears cookies", async () => {
    const client = new TestClient();
    client.setCookie("wv_refresh_token", "garbage-token", "/api/v1/auth");
    const res = await client.call(refresh, "POST", "/api/v1/auth/refresh");
    expect(res.status).toBe(401);
    expect(client.cookie("wv_refresh_token")).toBeUndefined();
  });
});

describe("Logout and session revocation", () => {
  it("logout revokes the session and clears both cookies (including the path-scoped refresh cookie)", async () => {
    const { client } = await registered();
    const refreshToken = client.cookie("wv_refresh_token")!;
    const res = await client.call(logout, "POST", "/api/v1/auth/logout");
    expect(res.status).toBe(200);
    expect(client.cookie("wv_access_token")).toBeUndefined();
    expect(client.cookie("wv_refresh_token")).toBeUndefined();

    const session = await Session.findOne({ refreshTokenHash: hashRefreshToken(refreshToken) }).lean();
    expect(session?.isRevoked).toBe(true);
    expect(session?.revokedReason).toBe("USER_LOGOUT");

    const replay = new TestClient();
    replay.setCookie("wv_refresh_token", refreshToken, "/api/v1/auth");
    expect((await replay.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(401);
  });

  it("logout still revokes when the access token has already expired", async () => {
    const { client } = await registered();
    const refreshToken = client.cookie("wv_refresh_token")!;
    client.setCookie("wv_access_token", "expired.or.invalid");
    await client.call(logout, "POST", "/api/v1/auth/logout");
    const session = await Session.findOne({ refreshTokenHash: hashRefreshToken(refreshToken) }).lean();
    expect(session?.isRevoked).toBe(true);
  });

  it("lists sessions and revokes another device's session", async () => {
    const { client, email } = await registered();
    const laptop = new TestClient();
    await laptop.call(login, "POST", "/api/v1/auth/login", { email, password: PASSWORD });

    const list = await client.call(listSessions, "GET", "/api/v1/auth/sessions");
    const sessions = list.json?.data as Array<{ id: string; current: boolean }>;
    expect(sessions).toHaveLength(2);
    const other = sessions.find((s) => !s.current)!;

    expect((await client.call(revokeSession, "DELETE", `/api/v1/auth/sessions/${other.id}`, undefined, { id: other.id })).status).toBe(200);
    const laptopMe = await laptop.call(me, "GET", "/api/v1/auth/me");
    expect(laptopMe.status).toBe(401);
    expect(laptopMe.json?.error?.code).toBe("SESSION_REVOKED");
  });

  it("cannot revoke another user's session", async () => {
    const a = await registered();
    const b = await registered();
    const bSession = await Session.findOne({ userId: b.data.user.id }).lean();
    const id = bSession!._id.toString();
    const res = await a.client.call(revokeSession, "DELETE", `/api/v1/auth/sessions/${id}`, undefined, { id });
    expect(res.status).toBe(404);
  });
});

describe("Account suspension and Super Admin boundaries", () => {
  it("suspension revokes sessions, blocks access, refresh and login", async () => {
    const admin = await registered("Admin");
    await User.updateOne({ _id: admin.data.user.id }, { $set: { systemRole: "SUPER_ADMIN" } });
    const victim = await registered("Victim");

    const res = await admin.client.call(setUserStatus, "PATCH", `/api/v1/admin/users/${victim.data.user.id}`, { status: "suspended" }, { id: victim.data.user.id });
    expect(res.status).toBe(200);
    expect((res.json?.data as { revokedSessions: number }).revokedSessions).toBeGreaterThanOrEqual(1);

    expect((await victim.client.call(me, "GET", "/api/v1/auth/me")).status).toBe(401);
    expect((await victim.client.call(refresh, "POST", "/api/v1/auth/refresh")).status).toBe(401);
    const relogin = await new TestClient().call(login, "POST", "/api/v1/auth/login", { email: victim.email, password: PASSWORD });
    expect(relogin.status).toBe(403);
    expect(relogin.json?.error?.code).toBe("ACCOUNT_SUSPENDED");
  });

  it("non-admins cannot use admin endpoints", async () => {
    const a = await registered();
    const b = await registered();
    const res = await a.client.call(setUserStatus, "PATCH", `/api/v1/admin/users/${b.data.user.id}`, { status: "suspended" }, { id: b.data.user.id });
    expect(res.status).toBe(403);
  });

  it("a Super Admin cannot switch into a workspace they are not a member of", async () => {
    const admin = await registered("Admin2");
    await User.updateOne({ _id: admin.data.user.id }, { $set: { systemRole: "SUPER_ADMIN" } });
    const other = await registered("Owner");
    const res = await admin.client.call(switchWorkspace, "POST", "/api/v1/workspaces/switch", { workspaceId: other.data.workspace.id });
    expect(res.status).toBe(403);
  });
});
