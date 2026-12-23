/**
 * Groq integration tests: real MongoDB + real GroqService/AiWritingService logic, with the Groq
 * HTTP API replaced by a programmable fake (MOCKED PROVIDER — no real quota is spent).
 */
import { describe, it, expect, beforeEach } from "vitest";
import mongoose from "mongoose";
import { useTestDatabase } from "../helpers/db";
import { TestClient } from "../helpers/http";
import { FakeGroq, completion, groqError, rateHeaders } from "../helpers/fake-groq";
import { POST as register } from "@/app/api/v1/auth/register/route";
import { GET as listCredentialsRoute } from "@/app/api/v1/groq/credentials/route";
import { GET as metricsRoute } from "@/app/api/v1/groq/metrics/route";
import { GroqClient } from "@/modules/groq/groq-client";
import { GroqService, MAX_ATTEMPTS } from "@/modules/groq/groq.service";
import { AiWritingService } from "@/modules/ai-writing/ai-writing.service";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { QuotaGroup } from "@/infrastructure/database/models/QuotaGroup";
import { GroqUsageEvent } from "@/infrastructure/database/models/GroqUsageEvent";
import { ProjectDocument } from "@/infrastructure/database/models/ProjectDocument";
import { decrypt } from "@/lib/crypto/encryption";
import { AppError } from "@/lib/errors";

useTestDatabase("groq");

const KEY_A = "gsk_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const KEY_B = "gsk_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
const KEY_C = "gsk_CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC";

let fake: FakeGroq;
let groq: GroqService;
let n = 0;

beforeEach(() => {
  fake = new FakeGroq();
  groq = new GroqService(new GroqClient({ baseUrl: "https://groq.test/openai/v1", timeoutMs: 2000, fetchImpl: fake.fetch }));
});

async function newUser() {
  const client = new TestClient();
  const res = await client.call(register, "POST", "/api/v1/auth/register", { name: "AI User", email: `ai${++n}@example.com`, password: "password-1234" });
  const data = res.json?.data as { user: { id: string }; workspace: { id: string } };
  return { client, userId: new mongoose.Types.ObjectId(data.user.id), workspaceId: new mongoose.Types.ObjectId(data.workspace.id) };
}

async function addKey(userId: mongoose.Types.ObjectId, apiKey: string, organizationName: string) {
  const res = await groq.addCredential(userId, { label: organizationName, apiKey, organizationName });
  return res;
}

const msg = [{ role: "user" as const, content: "hello" }];

describe("Credential management, encryption and masking", () => {
  it("rejects malformed keys and keys Groq refuses, storing nothing", async () => {
    const { userId } = await newUser();
    await expect(groq.addCredential(userId, { label: "x", apiKey: "sk-not-groq" })).rejects.toThrow(/Groq API key/);
    fake.onModels(KEY_A, () => groqError(401, "invalid_api_key"));
    await expect(addKey(userId, KEY_A, "Org")).rejects.toThrow(/rejected/);
    expect(await GroqCredential.countDocuments({ userId })).toBe(0);
  });

  it("stores the key encrypted (AES-256-GCM), masks it, and tests the connection for real", async () => {
    const { userId } = await newUser();
    const { credential, test } = await addKey(userId, KEY_A, "Acme");
    expect(test.status).toBe("CONNECTED");
    expect(credential.maskedKey).toMatch(/^gsk_\*+AAAA$/);
    expect(credential.availableModels).toEqual(["llama-3.1-8b-instant", "llama-3.3-70b-versatile"]); // whisper filtered out

    const raw = await GroqCredential.findOne({ userId }).select("+encryptedKey +keyFingerprint").lean();
    expect(JSON.stringify(raw)).not.toContain(KEY_A);
    expect(raw!.encryptedKey.iv).toBeTruthy();
    expect(raw!.encryptedKey.tag).toBeTruthy();
    expect(decrypt(raw!.encryptedKey)).toBe(KEY_A);

    // The test performed a models call plus a 1-token completion with the decrypted key.
    expect(fake.calls.map((c) => c.path)).toEqual(["/openai/v1/models", "/openai/v1/models", "/openai/v1/chat/completions"]);
    expect(fake.chatCalls()[0].apiKey).toBe(KEY_A);
    expect(fake.chatCalls()[0].body?.max_completion_tokens).toBe(1);

    const event = await GroqUsageEvent.findOne({ userId }).lean();
    expect(event).toMatchObject({ purpose: "connection_test", promptTokens: 42, completionTokens: 17, totalTokens: 59, outcome: "success" });

    const group = await QuotaGroup.findOne({ userId }).lean();
    expect(group?.providerSnapshot).toMatchObject({ requestsPerDayLimit: 1000, requestsPerDayRemaining: 999, tokensPerMinuteLimit: 6000 });
  });

  it("never returns the key or ciphertext through the API", async () => {
    const { client, userId } = await newUser();
    await addKey(userId, KEY_B, "Acme");
    const res = await client.call(listCredentialsRoute, "GET", "/api/v1/groq/credentials");
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(KEY_B);
    expect(res.text).not.toContain("ciphertext");
    expect(res.text).not.toContain("keyFingerprint");
    expect(res.text).toContain("gsk_");
  });

  it("rejects duplicate keys for the same user", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Acme");
    await expect(addKey(userId, KEY_A, "Acme")).rejects.toThrow(/already configured/);
  });

  it("supports enable/disable, model selection limited to available models, and deletion", async () => {
    const { userId } = await newUser();
    const { credential } = await addKey(userId, KEY_A, "Acme");
    const id = new mongoose.Types.ObjectId(credential.id);

    expect((await groq.updateCredential(userId, id, { isActive: false })).state).toBe("DISABLED");
    await expect(groq.updateCredential(userId, id, { preferredModel: "gpt-4o" })).rejects.toThrow(/not available/);
    expect((await groq.updateCredential(userId, id, { preferredModel: "llama-3.1-8b-instant" })).preferredModel).toBe("llama-3.1-8b-instant");

    await groq.deleteCredential(userId, id);
    expect(await GroqCredential.countDocuments({ userId })).toBe(0);
    expect(await QuotaGroup.countDocuments({ userId })).toBe(0);
  });
});

describe("Connection test outcomes", () => {
  it.each([
    ["invalid key", () => groqError(401, "invalid_api_key"), "INVALID_API_KEY"],
    ["rate limited", () => groqError(429, "rate_limit_exceeded", "slow down", { "retry-after": "5" }), "RATE_LIMITED"],
    ["model unavailable", () => groqError(404, "model_not_found"), "MODEL_UNAVAILABLE"],
    ["network error", () => ({ networkError: true }), "NETWORK_ERROR"],
  ] as const)("reports %s", async (_label, reply, expected) => {
    const { userId } = await newUser();
    const { credential } = await addKey(userId, KEY_A, "Acme");
    fake.onChat(KEY_A, reply);
    const result = await groq.testCredential(userId, new mongoose.Types.ObjectId(credential.id));
    expect(result.status).toBe(expected);
    const stored = await GroqCredential.findById(credential.id).lean();
    expect(stored?.connectionStatus).toBe(expected);
    expect(stored?.isValid).toBe(expected !== "INVALID_API_KEY");
  });

  it("reports MODEL_UNAVAILABLE without spending tokens when the model is not listed", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Acme");
    await GroqCredential.updateOne({ userId }, { $set: { preferredModel: "retired-model" } });
    fake.reset();
    const cred = await GroqCredential.findOne({ userId }).lean();
    const result = await groq.testCredential(userId, cred!._id);
    expect(result.status).toBe("MODEL_UNAVAILABLE");
    expect(fake.chatCalls()).toHaveLength(0);
  });
});

describe("Generation, usage tracking and quota routing", () => {
  it("records actual token usage and provider headers per request", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Acme");
    fake.onChat(KEY_A, () => completion("hi", { prompt_tokens: 120, completion_tokens: 30 }));
    const result = await groq.generate(userId, { purpose: "writing:improve", messages: msg, maxTokens: 100 });
    expect(result.usage).toEqual({ promptTokens: 120, completionTokens: 30, totalTokens: 150 });
    const event = await GroqUsageEvent.findById(result.usageEventId).lean();
    expect(event).toMatchObject({ purpose: "writing:improve", promptTokens: 120, completionTokens: 30, outcome: "success", statusCode: 200 });
  });

  it("pauses a group at ≥97% usage and routes new requests to an independent group", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    // Make org A the preferred group, then have it report 98% of its daily request limit.
    await QuotaGroup.updateOne({ userId, organizationId: "org-b" }, { $set: { lastSelectedAt: new Date() } });
    await QuotaGroup.updateOne({ userId, organizationId: "org-a" }, { $unset: { lastSelectedAt: 1, providerSnapshot: 1 } });
    await QuotaGroup.updateOne({ userId, organizationId: "org-b" }, { $unset: { providerSnapshot: 1 } });

    fake.onChat(KEY_A, () => ({ ...completion("from A"), headers: rateHeaders({ rpdLimit: 1000, rpdRemaining: 20 }) }));
    fake.reset();

    const first = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(first.content).toBe("from A");
    const groupA = await QuotaGroup.findOne({ userId, organizationId: "org-a" }).lean();
    expect(groupA?.status).toBe("NEAR_LIMIT");
    expect(groupA?.statusReason).toContain("requestsPerDay at 98% (provider)");
    expect(groupA?.resumeAt?.getTime()).toBeGreaterThan(Date.now() + 50 * 60_000);

    const second = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(second.content).toBe('{"result":"ok"}');
    expect(fake.chatCalls(KEY_A)).toHaveLength(1);
    expect(fake.chatCalls(KEY_B)).toHaveLength(1);
  });

  it("treats keys from the same organization as one quota group (paused together)", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Shared Org");
    await addKey(userId, KEY_B, "shared org"); // same org, different spelling
    expect(await QuotaGroup.countDocuments({ userId })).toBe(1);

    await QuotaGroup.updateOne({ userId }, { $set: { providerSnapshot: { requestsPerDayLimit: 100, requestsPerDayRemaining: 1, requestsPerDayResetAt: new Date(Date.now() + 3_600_000) } } });
    fake.reset();
    const err = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe("GROQ_QUOTA_EXHAUSTED");
    expect(err.statusCode).toBe(429);
    expect(fake.chatCalls()).toHaveLength(0); // neither key is called
  });

  it("on 429 puts the group in cooldown (honouring retry-after) and fails over in the same request", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    await QuotaGroup.updateMany({ userId }, { $unset: { lastSelectedAt: 1 } });
    await QuotaGroup.updateOne({ userId, organizationId: "org-b" }, { $set: { lastSelectedAt: new Date() } });

    fake.onChat(KEY_A, () => groqError(429, "rate_limit_exceeded", "Rate limit reached", { "retry-after": "42" }));
    fake.reset();

    const result = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(result.content).toBe('{"result":"ok"}');
    expect(fake.chatCalls().map((c) => c.apiKey)).toEqual([KEY_A, KEY_B]);

    const groupA = await QuotaGroup.findOne({ userId, organizationId: "org-a" }).lean();
    expect(groupA?.status).toBe("COOLDOWN");
    const remaining = (groupA!.resumeAt!.getTime() - Date.now()) / 1000;
    expect(remaining).toBeGreaterThan(35);
    expect(remaining).toBeLessThanOrEqual(42);

    // Next request does not touch the cooling-down group.
    fake.reset();
    await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(fake.chatCalls().map((c) => c.apiKey)).toEqual([KEY_B]);

    const outcomes = (await GroqUsageEvent.find({ userId, purpose: "t" }).sort({ timestamp: 1 }).lean()).map((e) => e.outcome);
    expect(outcomes).toEqual(["rate_limited", "success", "success"]);
  });

  it("recovers a group automatically once its cooldown has expired", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await QuotaGroup.updateOne({ userId }, { $set: { status: "COOLDOWN", resumeAt: new Date(Date.now() + 60_000) } });
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toThrow(/cooling down/);

    await QuotaGroup.updateOne({ userId }, { $set: { resumeAt: new Date(Date.now() - 1) } });
    const ok = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(ok.content).toBeTruthy();
    expect((await QuotaGroup.findOne({ userId }).lean())?.status).toBe("ACTIVE");
  });

  it("bounds retries: persistent provider errors stop after MAX_ATTEMPTS calls", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    await addKey(userId, KEY_C, "Org C");
    for (const k of [KEY_A, KEY_B, KEY_C]) fake.onChat(k, () => groqError(503, "service_unavailable"));
    fake.reset();
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toMatchObject({ code: "GROQ_PROVIDER_ERROR" });
    expect(fake.chatCalls().length).toBeLessThanOrEqual(MAX_ATTEMPTS);
    expect(fake.chatCalls().length).toBe(2); // initial + one transient retry
  });

  it("does not switch keys for an unavailable model", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    for (const k of [KEY_A, KEY_B]) fake.onChat(k, () => groqError(404, "model_not_found"));
    fake.reset();
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toMatchObject({ code: "GROQ_MODEL_UNAVAILABLE", statusCode: 422 });
    expect(fake.chatCalls()).toHaveLength(1);
  });

  it("does not switch keys for an invalid request", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    for (const k of [KEY_A, KEY_B]) fake.onChat(k, () => groqError(400, "invalid_request", "context too long"));
    fake.reset();
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toMatchObject({ code: "GROQ_BAD_REQUEST" });
    expect(fake.chatCalls()).toHaveLength(1);
  });

  it("marks a rejected key INVALID and fails over to another key", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    await addKey(userId, KEY_B, "Org B");
    await QuotaGroup.updateMany({ userId }, { $unset: { lastSelectedAt: 1 } });
    await QuotaGroup.updateOne({ userId, organizationId: "org-b" }, { $set: { lastSelectedAt: new Date() } });
    fake.onChat(KEY_A, () => groqError(401, "invalid_api_key"));
    fake.reset();
    const ok = await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    expect(ok.content).toBeTruthy();
    const credA = await GroqCredential.findOne({ userId, label: "Org A" }).lean();
    expect(credA).toMatchObject({ isValid: false, connectionStatus: "INVALID_API_KEY" });
  });

  it("explains when no key is configured", async () => {
    const { userId } = await newUser();
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toMatchObject({ code: "NO_GROQ_CREDENTIALS" });
  });

  it("reports usage with provider vs estimated sources and never fabricates missing limits", async () => {
    const { client, userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    const res = await client.call(metricsRoute, "GET", "/api/v1/groq/metrics");
    const data = res.json?.data as {
      overview: { configured: number; healthy: number; requestsLeftToday: number; requestsLeftThisMinute: number };
      today: { requests: number; promptTokens: number };
      keys: Array<{ limitsSource: Record<string, string>; dimensions: Array<{ dimension: string; source: string; used: number; remaining: number }> }>;
      history: unknown[];
      cutoffPercent: number;
    };
    expect(data.cutoffPercent).toBe(97);
    expect(data.overview).toMatchObject({ configured: 1, healthy: 1 });
    expect(data.today.requests).toBe(1);
    expect(data.today.promptTokens).toBe(42);
    expect(data.history).toHaveLength(14);
    // RPM/RPD/TPM/TPD from local counters (model defaults) plus the two Groq-reported dimensions.
    expect(data.keys[0].dimensions.map((d) => `${d.dimension}:${d.source}`)).toEqual([
      "requestsPerMinute:estimated",
      "requestsPerDay:estimated",
      "tokensPerMinute:estimated",
      "tokensPerDay:estimated",
      "requestsPerDay:provider",
      "tokensPerMinute:provider",
    ]);
    expect(data.keys[0].limitsSource.requestsPerDay).toBe("default");
    // llama-3.3-70b default RPD 1000 → 970 before the cutoff, 1 used.
    expect(data.overview.requestsLeftToday).toBe(969);
  });

  it("pauses a key when today's local count reaches 97% of a configured limit", async () => {
    const { userId } = await newUser();
    await addKey(userId, KEY_A, "Org A");
    const group = await QuotaGroup.findOne({ userId }).lean();
    await groq.updateQuotaGroupLimits(userId, group!._id, { requestsPerDay: 3 });
    // 1 connection test so far; this generation makes 2 of 3 = 67%, the next reaches 100%.
    await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    await groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 });
    const paused = await QuotaGroup.findOne({ userId }).lean();
    expect(paused?.status).toBe("NEAR_LIMIT");
    expect(paused?.statusReason).toContain("requestsPerDay");
    fake.reset();
    await expect(groq.generate(userId, { purpose: "t", messages: msg, maxTokens: 10 })).rejects.toMatchObject({ code: "GROQ_QUOTA_EXHAUSTED" });
    expect(fake.chatCalls()).toHaveLength(0);
  });
});

describe("AI writing assistant (mocked provider)", () => {
  async function setup() {
    const u = await newUser();
    await addKey(u.userId, KEY_A, "Org A");
    const projectId = new mongoose.Types.ObjectId();
    const doc = await ProjectDocument.create({ workspaceId: u.workspaceId, projectId, createdBy: u.userId, title: "Notes", revision: 1 });
    return { ...u, documentId: doc._id, writer: new AiWritingService(groq) };
  }

  const rough = "today i worked on fixing the login thing and refresh token issues, tested logout and some edge cases are still left";

  it("returns a proposal and sends only the selected text with a bounded token budget", async () => {
    const { userId, workspaceId, documentId, writer } = await setup();
    const proposal = "Improved the authentication workflow by addressing login and refresh-token handling issues. Validated logout; some edge cases remain.";
    fake.onChat(KEY_A, () => completion(JSON.stringify({ result: proposal })));
    fake.reset();

    const result = await writer.propose(workspaceId, userId, { documentId, action: "progress_summary", text: rough });
    expect(result).toMatchObject({ action: "progress_summary", original: rough, proposal });

    const call = fake.chatCalls()[0];
    expect(call.body?.max_completion_tokens).toBe(1000);
    expect(call.body?.messages?.[1].content).toContain(rough);
    expect(call.body?.messages?.[0].content).toContain("Never add achievements");
    expect(JSON.stringify(call.body)).not.toContain("Notes"); // document title/other content not sent

    // The document itself is never modified by a proposal.
    expect((await ProjectDocument.findById(documentId).lean())?.revision).toBe(1);
  });

  it("rejects malformed model output and records it as invalid_output", async () => {
    const { userId, workspaceId, documentId, writer } = await setup();
    fake.onChat(KEY_A, () => completion("Here is your text: improved stuff"));
    await expect(writer.propose(workspaceId, userId, { documentId, action: "improve", text: rough })).rejects.toMatchObject({ code: "AI_INVALID_OUTPUT" });
    const last = await GroqUsageEvent.findOne({ userId, purpose: "writing:improve" }).lean();
    expect(last).toMatchObject({ outcome: "invalid_output", errorCode: "INVALID_JSON", promptTokens: 42 });
  });

  it("rejects truncated output instead of returning partial text", async () => {
    const { userId, workspaceId, documentId, writer } = await setup();
    fake.onChat(KEY_A, () => completion('{"result":"partial', undefined, "length"));
    await expect(writer.propose(workspaceId, userId, { documentId, action: "improve", text: rough })).rejects.toMatchObject({ code: "AI_OUTPUT_TRUNCATED" });
  });

  it("bounds input size and requires access to the document", async () => {
    const { userId, workspaceId, documentId, writer } = await setup();
    fake.reset();
    await expect(writer.propose(workspaceId, userId, { documentId, action: "improve", text: "x".repeat(12001) })).rejects.toMatchObject({ code: "SELECTION_TOO_LONG" });
    await expect(
      writer.propose(new mongoose.Types.ObjectId(), userId, { documentId, action: "improve", text: rough })
    ).rejects.toMatchObject({ code: "DOCUMENT_NOT_FOUND" });
    expect(fake.chatCalls()).toHaveLength(0);
  });
});
