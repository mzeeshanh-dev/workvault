/**
 * Groq key management, round-robin rotation and failover. Real MongoDB and real services;
 * Groq's HTTP API is a programmable fake (MOCKED PROVIDER — no real Groq account is used).
 */
import { describe, it, expect, beforeEach } from "vitest";
import mongoose from "mongoose";
import { setupTestDatabase } from "../helpers/db";
import { FakeGroq, completion, groqError, rateHeaders } from "../helpers/fake-groq";
import { KEYS, createAccount } from "../helpers/fixtures";
import { GroqClient } from "@/modules/groq/groq-client";
import { GroqCredentialService } from "@/modules/groq/groq-credential.service";
import { GroqGateway } from "@/modules/groq/groq-gateway.service";
import { GroqUsageService } from "@/modules/groq/groq-usage.service";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { GroqUsageEvent } from "@/infrastructure/database/models/GroqUsageEvent";
import { QuotaGroup } from "@/infrastructure/database/models/QuotaGroup";
import { decrypt } from "@/lib/crypto/encryption";
import { AppError, RateLimitError } from "@/lib/errors";
import { GET as listCredentialsRoute } from "@/app/api/v1/groq/credentials/route";
import { PATCH as patchCredentialRoute, DELETE as deleteCredentialRoute } from "@/app/api/v1/groq/credentials/[id]/route";

setupTestDatabase("groq");

type Id = mongoose.Types.ObjectId;
let fake: FakeGroq;
let credentials: GroqCredentialService;
let gateway: GroqGateway;

beforeEach(() => {
  fake = new FakeGroq();
  const client = new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch });
  const usage = new GroqUsageService();
  credentials = new GroqCredentialService(client, usage);
  gateway = new GroqGateway(client, usage);
});

async function userWithKeys(keys: string[]) {
  const account = await createAccount();
  for (const [i, apiKey] of keys.entries()) await credentials.addCredential(account.userId, { label: `Account ${i + 1}`, apiKey });
  fake.reset();
  return account;
}

const request = { purpose: "test", maxTokens: 20, messages: [{ role: "user" as const, content: "hi" }] };
const usedKey = () => fake.chatCalls().at(-1)?.apiKey;

describe("Credential storage", () => {
  it("encrypts keys, masks them, rejects duplicates and keys Groq refuses", async () => {
    const account = await createAccount();
    await expect(credentials.addCredential(account.userId, { label: "x", apiKey: "sk-not-groq" })).rejects.toThrow(/Groq API key/);
    fake.onModels(KEYS.E, () => groqError(401, "invalid_api_key"));
    await expect(credentials.addCredential(account.userId, { label: "bad", apiKey: KEYS.E })).rejects.toThrow(/rejected/);

    const { credential, test } = await credentials.addCredential(account.userId, { label: "Main", apiKey: KEYS.A });
    expect(test.status).toBe("CONNECTED");
    expect(credential.maskedKey).toMatch(/^gsk_\*+AAAA$/);
    await expect(credentials.addCredential(account.userId, { label: "dup", apiKey: KEYS.A })).rejects.toThrow(/already configured/);

    const raw = await GroqCredential.findOne({ userId: account.userId }).select("+encryptedKey").lean();
    expect(JSON.stringify(raw)).not.toContain(KEYS.A);
    expect(decrypt(raw!.encryptedKey)).toBe(KEYS.A);
  });

  it("never returns key material over the API and scopes keys to their owner", async () => {
    const a = await userWithKeys([KEYS.A]);
    const b = await createAccount();
    const list = await a.client.call(listCredentialsRoute, "GET", "/api/v1/groq/credentials");
    expect(list.text).not.toContain(KEYS.A);
    expect(list.text).not.toMatch(/ciphertext|encryptedKey|keyFingerprint/);
    const id = (list.json?.data as Array<{ id: string }>)[0].id;

    expect((await b.client.call(listCredentialsRoute, "GET", "/api/v1/groq/credentials")).json?.data).toEqual([]);
    expect((await b.client.call(patchCredentialRoute, "PATCH", "/x", { label: "stolen" }, { id })).status).toBe(404);
    expect((await b.client.call(deleteCredentialRoute, "DELETE", "/x", undefined, { id })).status).toBe(404);
    // B has no keys: B's AI requests never fall back to A's keys.
    await expect(gateway.generate(b.userId, request)).rejects.toMatchObject({ code: "NO_GROQ_CREDENTIALS" });
  });
});

describe("Round-robin rotation", () => {
  it("uses keys 1,2,3,4,1,2 for consecutive requests", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B, KEYS.C, KEYS.D]);
    const order: string[] = [];
    for (let i = 0; i < 6; i++) {
      await gateway.generate(userId, request);
      order.push(usedKey()!);
    }
    expect(order).toEqual([KEYS.A, KEYS.B, KEYS.C, KEYS.D, KEYS.A, KEYS.B]);
  });

  it("spreads concurrent requests evenly (atomic MongoDB counter, no process-local state)", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B, KEYS.C, KEYS.D]);
    // A second gateway instance stands in for another serverless instance.
    const other = new GroqGateway(new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch }));
    await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? gateway : other).generate(userId, request)));
    const counts = [KEYS.A, KEYS.B, KEYS.C, KEYS.D].map((k) => fake.chatCalls(k).length);
    expect(counts).toEqual([3, 3, 3, 3]);
  });

  it("skips disabled keys and keeps rotating over the rest", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B, KEYS.C]);
    const b = await GroqCredential.findOne({ userId, maskedKey: /BBBB$/ });
    await credentials.updateCredential(userId, b!._id, { isActive: false });
    const order: string[] = [];
    for (let i = 0; i < 4; i++) {
      await gateway.generate(userId, request);
      order.push(usedKey()!);
    }
    expect(order).not.toContain(KEYS.B);
    expect(new Set(order)).toEqual(new Set([KEYS.A, KEYS.C]));
  });

  it("keeps one user's rotation independent from another's", async () => {
    const u1 = await userWithKeys([KEYS.A, KEYS.B]);
    const u2 = await userWithKeys([KEYS.C, KEYS.D]);
    await gateway.generate(u1.userId, request);
    expect(usedKey()).toBe(KEYS.A);
    await gateway.generate(u2.userId, request);
    expect(usedKey()).toBe(KEYS.C);
    await gateway.generate(u1.userId, request);
    expect(usedKey()).toBe(KEYS.B);
  });
});

describe("Failover and cooldowns", () => {
  async function stateOf(userId: Id, suffix: string) {
    return GroqCredential.findOne({ userId, maskedKey: new RegExp(`${suffix}$`) }).lean();
  }

  it("429: cools the key (Retry-After) and its quota group, then serves the request with the next key", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B]);
    fake.onChat(KEYS.A, () => groqError(429, "rate_limit_exceeded", "slow down", { "retry-after": "30", ...rateHeaders() }));
    const res = await gateway.generate(userId, request);
    expect(res.attempts).toBe(2);
    expect(usedKey()).toBe(KEYS.B);
    const a = await stateOf(userId, "AAAA");
    expect(a!.cooldownUntil!.getTime()).toBeGreaterThan(Date.now() + 25_000);
    expect((await QuotaGroup.findById(a!.quotaGroupId).lean())!.status).toBe("COOLDOWN");

    // While A cools down, every request goes to B.
    fake.reset();
    for (let i = 0; i < 3; i++) await gateway.generate(userId, request);
    expect(fake.chatCalls(KEYS.A)).toHaveLength(0);
  });

  it("401: marks the key invalid until it is re-tested; requests continue on other keys", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B]);
    fake.onChat(KEYS.A, () => groqError(401, "invalid_api_key"));
    await gateway.generate(userId, request);
    const a = await stateOf(userId, "AAAA");
    expect(a).toMatchObject({ isValid: false, connectionStatus: "INVALID_API_KEY" });

    // Re-validating after fixing the key at Groq clears the state.
    fake.onChat(KEYS.A, () => completion("OK"));
    const test = await credentials.testCredential(userId, a!._id);
    expect(test.status).toBe("CONNECTED");
    expect((await stateOf(userId, "AAAA"))!.isValid).toBe(true);
  });

  it("403: distinguishes access denial (15-minute cooldown, key stays valid) from model permission errors", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B, KEYS.C]);
    fake.onChat(KEYS.A, () => groqError(403, "permission_denied", "Forbidden"));
    await gateway.generate(userId, request);
    const a = await stateOf(userId, "AAAA");
    expect(a).toMatchObject({ isValid: true, connectionStatus: "FORBIDDEN" });
    expect(a!.cooldownUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);

    fake.onChat(KEYS.B, () => groqError(403, "model_permission_blocked_org", "blocked"));
    const res = await gateway.generate(userId, request);
    expect(res.credentialId).toBe((await stateOf(userId, "CCCC"))!._id.toString());
    expect((await stateOf(userId, "BBBB"))!.connectionStatus).toBe("MODEL_UNAVAILABLE");
  });

  it("5xx / network: short exponential cooldown and failover; a lone key gets one retry", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B]);
    fake.onChat(KEYS.A, () => ({ networkError: true }));
    const res = await gateway.generate(userId, request);
    expect(res.attempts).toBe(2);
    const a = await stateOf(userId, "AAAA");
    expect(a!.consecutiveFailures).toBe(1);
    expect(a!.cooldownUntil!.getTime()).toBeGreaterThan(Date.now());

    const lone = await userWithKeys([KEYS.C]);
    let calls = 0;
    fake.onChat(KEYS.C, () => (++calls === 1 ? groqError(503, "service_unavailable") : completion("recovered")));
    const r = await gateway.generate(lone.userId, request);
    expect(r.content).toBe("recovered");
    expect(calls).toBe(2);
  });

  it("all keys unavailable: a useful 429 with retry timing, and a bounded number of calls", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B, KEYS.C, KEYS.D, KEYS.E]);
    for (const k of [KEYS.A, KEYS.B, KEYS.C, KEYS.D, KEYS.E]) fake.onChat(k, () => groqError(429, "rate_limit_exceeded", "limit", { "retry-after": "20" }));
    const err = await gateway.generate(userId, request).catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(fake.chatCalls()).toHaveLength(4); // MAX_KEY_ATTEMPTS, never all keys forever

    // The next request tries the one key not attempted yet (E), which is also limited…
    fake.reset();
    await expect(gateway.generate(userId, request)).rejects.toMatchObject({ code: "GROQ_RATE_LIMITED" });
    expect(fake.chatCalls()).toHaveLength(1);
    // …after which no key is eligible and no call is made at all.
    fake.reset();
    const next = await gateway.generate(userId, request).catch((e) => e);
    expect(fake.chatCalls()).toHaveLength(0);
    expect(next).toMatchObject({ code: "GROQ_ALL_KEYS_UNAVAILABLE" });
    expect((next as RateLimitError).retryAfterSeconds).toBeGreaterThan(0);
  });

  it("other 4xx errors are returned immediately without trying more keys", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B]);
    fake.onChat(KEYS.A, () => groqError(400, "invalid_request", "bad"));
    await expect(gateway.generate(userId, request)).rejects.toBeInstanceOf(AppError);
    expect(fake.chatCalls()).toHaveLength(1);
  });

  it("records usage with tokens, latency, outcome and attempt — never key or prompt content", async () => {
    const { userId } = await userWithKeys([KEYS.A, KEYS.B]);
    fake.onChat(KEYS.A, () => groqError(500, "internal"));
    await gateway.generate(userId, { ...request, messages: [{ role: "user", content: "SECRET PROMPT TEXT" }] });
    const events = await GroqUsageEvent.find({ userId, purpose: "test" }).sort({ timestamp: 1 }).lean();
    expect(events.map((e) => [e.outcome, e.attempt])).toEqual([
      ["provider_error", 0],
      ["success", 1],
    ]);
    expect(events[1]).toMatchObject({ promptTokens: 42, completionTokens: 17 });
    expect(JSON.stringify(events)).not.toMatch(/SECRET PROMPT|gsk_/);
  });
});
