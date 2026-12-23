import "server-only";
import crypto from "crypto";
import mongoose from "mongoose";
import { GroqCredential, IGroqCredential, ConnectionStatus } from "@/infrastructure/database/models/GroqCredential";
import { QuotaGroup, IQuotaGroup, IConfiguredLimits } from "@/infrastructure/database/models/QuotaGroup";
import { GroqUsageEvent, UsageOutcome } from "@/infrastructure/database/models/GroqUsageEvent";
import { User } from "@/infrastructure/database/models/User";
import { defaultLimitsFor, ModelLimits } from "@/lib/ai/groq-model-limits";
import { dayBounds } from "@/lib/time/timezone";
import { encrypt, decrypt, maskSecret } from "@/lib/crypto/encryption";
import { AppError, ConflictError, NotFoundError, RateLimitError, ServiceUnavailableError, ValidationError } from "@/lib/errors";
import { env } from "@/lib/config/env";
import { logger } from "@/lib/logger";
import {
  ChatCompletion,
  ChatCompletionRequest,
  ChatMessage,
  GroqClient,
  GroqNetworkError,
  GroqResponse,
  isChatModel,
} from "@/modules/groq/groq-client";
import { ParsedRateLimit } from "@/modules/groq/rate-limit-headers";
import {
  DimensionUsage,
  EMPTY_WINDOW,
  GroupEvaluation,
  UsageWindow,
  classifyGroqError,
  computeDimensions,
  cooldownUntil,
  evaluateGroup,
  rankGroups,
  remainingBeforeCutoff,
} from "@/modules/groq/quota-policy";

type Id = mongoose.Types.ObjectId;

export const GROQ_KEY_PATTERN = /^gsk_[A-Za-z0-9]{20,}$/;
/** Hard ceiling on attempts per generation (initial + failovers + one transient retry). */
export const MAX_ATTEMPTS = 3;

export interface AddCredentialInput {
  label: string;
  apiKey: string;
  organizationName?: string;
  preferredModel?: string;
}

export interface UpdateCredentialInput {
  label?: string;
  isActive?: boolean;
  preferredModel?: string;
  organizationName?: string;
}

export interface GenerationRequest {
  purpose: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  json?: boolean;
}

export interface GenerationResult {
  content: string;
  finishReason: string | null;
  model: string;
  credentialId: string;
  quotaGroupId: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
  usageEventId: string;
}

export interface ConnectionTestResult {
  status: ConnectionStatus;
  message: string;
  model?: string;
  modelsAvailable: number;
  latencyMs?: number;
  rateLimit?: Omit<ParsedRateLimit, "present">;
}

function normalizeOrg(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "default";
}

function fingerprint(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey).digest("hex");
}

function outcomeFor(kind: ReturnType<typeof classifyGroqError>): UsageOutcome {
  switch (kind) {
    case "rate_limited":
      return "rate_limited";
    case "invalid_key":
      return "invalid_key";
    case "model_error":
      return "model_error";
    default:
      return "provider_error";
  }
}

const SAFE_CREDENTIAL_FIELDS =
  "label maskedKey organizationName quotaGroupId preferredModel availableModels modelsFetchedAt isActive isValid connectionStatus connectionMessage lastTestedAt lastUsedAt lastErrorAt createdAt";

export class GroqService {
  constructor(private readonly client: GroqClient = new GroqClient()) {}

  // ───────────────────────────── Credentials ─────────────────────────────

  /**
   * Stores a new key (encrypted) and immediately runs a connection test.
   * A key that Groq rejects as invalid is never stored.
   */
  async addCredential(userId: Id, input: AddCredentialInput) {
    const apiKey = input.apiKey.trim();
    if (!GROQ_KEY_PATTERN.test(apiKey)) {
      throw new ValidationError("That does not look like a Groq API key (expected 'gsk_' followed by letters and digits).");
    }

    const keyFingerprint = fingerprint(apiKey);
    if (await GroqCredential.exists({ userId, keyFingerprint })) {
      throw new ConflictError("This API key is already configured", "DUPLICATE_CREDENTIAL");
    }

    // Validate the key before persisting anything. Only a definite rejection blocks saving;
    // a network problem still lets the user save and test again later.
    let models: string[] = [];
    let modelsFetched = false;
    try {
      const res = await this.client.listModels(apiKey);
      if (!res.ok && classifyGroqError(res.status, res.error?.code) === "invalid_key") {
        throw new ValidationError("Groq rejected this API key (invalid or revoked).");
      }
      if (res.ok && res.data?.data) {
        models = res.data.data.filter((m) => m.active !== false && isChatModel(m.id)).map((m) => m.id).sort();
        modelsFetched = true;
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (!(err instanceof GroqNetworkError)) throw err;
    }

    const preferredModel =
      input.preferredModel?.trim() ||
      (models.includes(env.groqDefaultModel) ? env.groqDefaultModel : models[0]) ||
      env.groqDefaultModel;

    // Without an explicit organization each key gets its own quota group (typical: one key per Groq account).
    const organizationName = input.organizationName?.trim() || input.label.trim() || `Key ${maskSecret(apiKey).slice(-4)}`;
    const group = await this.ensureQuotaGroup(userId, organizationName);

    const credential = await GroqCredential.create({
      userId,
      label: input.label.trim() || "Groq key",
      quotaGroupId: group._id,
      organizationName,
      encryptedKey: encrypt(apiKey),
      maskedKey: maskSecret(apiKey),
      keyFingerprint,
      preferredModel,
      availableModels: models,
      modelsFetchedAt: modelsFetched ? new Date() : undefined,
      isActive: true,
      isValid: true,
      connectionStatus: "UNTESTED",
    });

    const test = await this.testCredential(userId, credential._id);
    logger.info("Groq credential added", { userId: userId.toString(), credentialId: credential._id.toString(), status: test.status });

    return { credential: await this.getCredential(userId, credential._id), test };
  }

  async listCredentials(userId: Id) {
    const [credentials, groups] = await Promise.all([
      GroqCredential.find({ userId }).select(SAFE_CREDENTIAL_FIELDS).sort({ createdAt: 1 }).lean(),
      QuotaGroup.find({ userId }).select("name status statusReason resumeAt").lean(),
    ]);
    const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
    const now = new Date();

    return credentials.map((c) => {
      const group = groupById.get(c.quotaGroupId.toString());
      return {
        id: c._id.toString(),
        label: c.label,
        maskedKey: c.maskedKey,
        organizationName: c.organizationName,
        quotaGroupId: c.quotaGroupId.toString(),
        quotaGroupName: group?.name,
        preferredModel: c.preferredModel,
        availableModels: c.availableModels,
        modelsFetchedAt: c.modelsFetchedAt,
        isActive: c.isActive,
        isValid: c.isValid,
        connectionStatus: c.connectionStatus,
        connectionMessage: c.connectionMessage,
        lastTestedAt: c.lastTestedAt,
        lastUsedAt: c.lastUsedAt,
        state: this.credentialState(c, group, now),
        resumeAt: group?.resumeAt && group.resumeAt > now ? group.resumeAt : undefined,
        createdAt: c.createdAt,
      };
    });
  }

  private async getCredential(userId: Id, credentialId: Id) {
    const list = await this.listCredentials(userId);
    const found = list.find((c) => c.id === credentialId.toString());
    if (!found) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");
    return found;
  }

  /** DISABLED / INVALID are credential-level; otherwise the quota group's state applies. */
  private credentialState(
    c: { isActive: boolean; isValid: boolean },
    group: { status: string; resumeAt?: Date } | undefined,
    now: Date
  ): "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN" | "INVALID" | "DISABLED" {
    if (!c.isActive) return "DISABLED";
    if (!c.isValid) return "INVALID";
    if (group && group.status !== "ACTIVE" && group.resumeAt && group.resumeAt > now) {
      return group.status as "NEAR_LIMIT" | "COOLDOWN";
    }
    return "ACTIVE";
  }

  async updateCredential(userId: Id, credentialId: Id, input: UpdateCredentialInput) {
    const credential = await GroqCredential.findOne({ _id: credentialId, userId });
    if (!credential) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");

    if (input.label !== undefined) credential.label = input.label.trim() || credential.label;
    if (input.isActive !== undefined) credential.isActive = input.isActive;
    if (input.preferredModel !== undefined) {
      const model = input.preferredModel.trim();
      if (credential.availableModels.length > 0 && !credential.availableModels.includes(model)) {
        throw new ValidationError(`Model '${model}' is not available to this key. Refresh the model list and choose another.`);
      }
      credential.preferredModel = model;
      if (credential.connectionStatus === "MODEL_UNAVAILABLE") credential.connectionStatus = "UNTESTED";
    }

    const previousGroupId = credential.quotaGroupId;
    if (input.organizationName !== undefined && input.organizationName.trim() !== credential.organizationName) {
      const group = await this.ensureQuotaGroup(userId, input.organizationName);
      credential.organizationName = input.organizationName.trim();
      credential.quotaGroupId = group._id;
    }

    await credential.save();
    if (!previousGroupId.equals(credential.quotaGroupId)) await this.removeGroupIfEmpty(userId, previousGroupId);
    return this.getCredential(userId, credentialId);
  }

  async deleteCredential(userId: Id, credentialId: Id) {
    const credential = await GroqCredential.findOneAndDelete({ _id: credentialId, userId });
    if (!credential) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");
    await this.removeGroupIfEmpty(userId, credential.quotaGroupId);
    return { deleted: true };
  }

  async updateQuotaGroupLimits(userId: Id, groupId: Id, limits: IConfiguredLimits) {
    const group = await QuotaGroup.findOneAndUpdate(
      { _id: groupId, userId },
      { $set: { configuredLimits: limits } },
      { new: true, runValidators: true }
    ).lean();
    if (!group) throw new NotFoundError("Quota group not found", "QUOTA_GROUP_NOT_FOUND");
    return { id: group._id.toString(), configuredLimits: group.configuredLimits };
  }

  private async ensureQuotaGroup(userId: Id, organizationName: string): Promise<IQuotaGroup> {
    const organizationId = normalizeOrg(organizationName);
    return QuotaGroup.findOneAndUpdate(
      { userId, organizationId },
      { $setOnInsert: { userId, organizationId, name: organizationName.trim() || "Default Organization", status: "ACTIVE" } },
      { upsert: true, new: true }
    ) as Promise<IQuotaGroup>;
  }

  private async removeGroupIfEmpty(userId: Id, groupId: Id) {
    if (!(await GroqCredential.exists({ userId, quotaGroupId: groupId }))) {
      await QuotaGroup.deleteOne({ _id: groupId, userId });
    }
  }

  private decryptKey(credential: IGroqCredential): string {
    return decrypt(credential.encryptedKey);
  }

  // ───────────────────────────── Connection test & models ─────────────────────────────

  /**
   * Real connection test: decrypts the key server-side, lists models (validates the key) and
   * sends a 1-token completion to the preferred model (validates model access and captures
   * rate-limit headers). Nothing is simulated.
   */
  async testCredential(userId: Id, credentialId: Id): Promise<ConnectionTestResult> {
    const credential = await GroqCredential.findOne({ _id: credentialId, userId }).select("+encryptedKey");
    if (!credential) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");

    const result = await this.runConnectionTest(userId, credential);

    credential.connectionStatus = result.status;
    credential.connectionMessage = result.message;
    credential.lastTestedAt = new Date();
    if (result.status === "INVALID_API_KEY") {
      credential.isValid = false;
      credential.lastErrorAt = new Date();
    } else if (result.status === "CONNECTED" || result.status === "RATE_LIMITED" || result.status === "MODEL_UNAVAILABLE") {
      // Groq accepted the key, so it is valid even if the model or quota is the problem.
      credential.isValid = true;
    }
    await credential.save();

    return result;
  }

  private async runConnectionTest(userId: Id, credential: IGroqCredential): Promise<ConnectionTestResult> {
    let apiKey: string;
    try {
      apiKey = this.decryptKey(credential);
    } catch {
      return { status: "CONFIGURATION_MISSING", message: "The server cannot decrypt this key (encryption key missing or rotated).", modelsAvailable: 0 };
    }

    // Step 1 — key validity and model discovery (costs no tokens).
    let modelsRes: GroqResponse<{ data: { id: string; active?: boolean }[] }>;
    try {
      modelsRes = await this.client.listModels(apiKey);
    } catch (err) {
      return { status: "NETWORK_ERROR", message: (err as Error).message, modelsAvailable: credential.availableModels.length };
    }

    if (!modelsRes.ok) {
      const kind = classifyGroqError(modelsRes.status, modelsRes.error?.code);
      if (kind === "invalid_key") return { status: "INVALID_API_KEY", message: "Groq rejected this API key.", modelsAvailable: 0 };
      if (kind === "rate_limited") return { status: "RATE_LIMITED", message: "Groq is rate limiting this organization.", modelsAvailable: credential.availableModels.length };
      return { status: "PROVIDER_ERROR", message: modelsRes.error?.message ?? "Groq returned an error.", modelsAvailable: credential.availableModels.length };
    }

    const models = (modelsRes.data?.data ?? []).filter((m) => m.active !== false && isChatModel(m.id)).map((m) => m.id).sort();
    credential.availableModels = models;
    credential.modelsFetchedAt = new Date();

    if (!models.includes(credential.preferredModel)) {
      return {
        status: "MODEL_UNAVAILABLE",
        message: `Model '${credential.preferredModel}' is not available to this key. Choose one of the ${models.length} available models.`,
        modelsAvailable: models.length,
      };
    }

    // Step 2 — minimal completion against the preferred model; also yields rate-limit headers.
    const request: ChatCompletionRequest = {
      model: credential.preferredModel,
      messages: [{ role: "user", content: "Reply with OK." }],
      max_completion_tokens: 1,
      temperature: 0,
    };

    let res: GroqResponse<ChatCompletion>;
    try {
      res = await this.client.chatCompletion(apiKey, request);
    } catch (err) {
      return { status: "NETWORK_ERROR", message: (err as Error).message, modelsAvailable: models.length };
    }

    const group = await QuotaGroup.findById(credential.quotaGroupId);
    if (group) await this.recordAttempt(userId, credential, group, credential.preferredModel, "connection_test", res);

    const { present: _present, ...rateLimit } = res.rateLimit;
    void _present;
    if (res.ok) {
      return { status: "CONNECTED", message: "Connected to Groq.", model: credential.preferredModel, modelsAvailable: models.length, latencyMs: res.durationMs, rateLimit };
    }

    const kind = classifyGroqError(res.status, res.error?.code);
    const status: ConnectionStatus =
      kind === "invalid_key" ? "INVALID_API_KEY" : kind === "rate_limited" ? "RATE_LIMITED" : kind === "model_error" ? "MODEL_UNAVAILABLE" : "PROVIDER_ERROR";
    return { status, message: res.error?.message ?? `Groq returned HTTP ${res.status}`, model: credential.preferredModel, modelsAvailable: models.length, latencyMs: res.durationMs, rateLimit };
  }

  async refreshModels(userId: Id, credentialId: Id) {
    const credential = await GroqCredential.findOne({ _id: credentialId, userId }).select("+encryptedKey");
    if (!credential) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");

    let res: GroqResponse<{ data: { id: string; active?: boolean }[] }>;
    try {
      res = await this.client.listModels(this.decryptKey(credential));
    } catch (err) {
      if (err instanceof GroqNetworkError) throw new ServiceUnavailableError(err.message, "GROQ_UNREACHABLE");
      throw err;
    }
    if (!res.ok) {
      throw new AppError(res.error?.message ?? "Groq returned an error", res.status === 401 ? 400 : 502, "GROQ_MODELS_FAILED");
    }

    credential.availableModels = (res.data?.data ?? []).filter((m) => m.active !== false && isChatModel(m.id)).map((m) => m.id).sort();
    credential.modelsFetchedAt = new Date();
    await credential.save();
    return { models: credential.availableModels, preferredModel: credential.preferredModel };
  }

  // ───────────────────────────── Generation with quota-aware routing ─────────────────────────────

  /**
   * Sends a chat completion using the best available quota group.
   *
   * - 429 → the whole quota group goes into COOLDOWN (retry-after / reset), next group is tried.
   * - 401/403 → that credential is marked INVALID, another credential is tried.
   * - model errors and other 4xx → returned to the caller (switching keys would not help).
   * - 5xx / network → one retry on the same credential, then fail.
   * At most MAX_ATTEMPTS calls are made per request.
   */
  async generate(userId: Id, request: GenerationRequest): Promise<GenerationResult> {
    const excludedGroups = new Set<string>();
    const excludedCredentials = new Set<string>();
    let transientRetryUsed = false;
    let lastError: AppError | null = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      let selection: { credential: IGroqCredential; group: IQuotaGroup };
      try {
        selection = await this.selectCredential(userId, excludedGroups, excludedCredentials);
      } catch (err) {
        // Nothing left to fail over to: report the error that caused the failover, not "no capacity".
        throw lastError ?? err;
      }
      const { credential, group } = selection;
      const apiKey = this.decryptKey(credential);
      const model = credential.preferredModel;

      let res: GroqResponse<ChatCompletion>;
      try {
        res = await this.client.chatCompletion(apiKey, {
          model,
          messages: request.messages,
          max_completion_tokens: request.maxTokens,
          temperature: request.temperature ?? 0.3,
          ...(request.json ? { response_format: { type: "json_object" as const } } : {}),
        });
      } catch (err) {
        if (!(err instanceof GroqNetworkError)) throw err;
        await this.recordFailure(userId, credential, group, model, request.purpose, "network_error", 0, err.timedOut ? "TIMEOUT" : "NETWORK");
        lastError = new ServiceUnavailableError(err.message, "GROQ_UNREACHABLE");
        if (!transientRetryUsed) {
          transientRetryUsed = true;
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw lastError;
      }

      const usageEventId = await this.recordAttempt(userId, credential, group, model, request.purpose, res);

      if (res.ok && res.data) {
        await GroqCredential.updateOne({ _id: credential._id }, { $set: { lastUsedAt: new Date(), connectionStatus: "CONNECTED" } });
        const choice = res.data.choices?.[0];
        return {
          content: choice?.message?.content ?? "",
          finishReason: choice?.finish_reason ?? null,
          model: res.data.model || model,
          credentialId: credential._id.toString(),
          quotaGroupId: group._id.toString(),
          usage: {
            promptTokens: res.data.usage?.prompt_tokens ?? 0,
            completionTokens: res.data.usage?.completion_tokens ?? 0,
            totalTokens: res.data.usage?.total_tokens ?? 0,
          },
          usageEventId,
        };
      }

      const kind = classifyGroqError(res.status, res.error?.code);
      const message = res.error?.message ?? `Groq returned HTTP ${res.status}`;

      if (kind === "rate_limited") {
        excludedGroups.add(group._id.toString());
        lastError = new RateLimitError("Groq rate limit reached for this organization.", {
          retryAfter: res.rateLimit.retryAfterMs ? Math.ceil(res.rateLimit.retryAfterMs / 1000) : undefined,
        }, "GROQ_RATE_LIMITED");
        continue; // failover to another quota group
      }

      if (kind === "invalid_key") {
        await GroqCredential.updateOne(
          { _id: credential._id },
          { $set: { isValid: false, connectionStatus: "INVALID_API_KEY", connectionMessage: message, lastErrorAt: new Date() } }
        );
        excludedCredentials.add(credential._id.toString());
        lastError = new AppError("A Groq API key was rejected and has been disabled.", 502, "GROQ_INVALID_KEY");
        continue;
      }

      if (kind === "model_error") {
        await GroqCredential.updateOne(
          { _id: credential._id },
          { $set: { connectionStatus: "MODEL_UNAVAILABLE", connectionMessage: message, lastErrorAt: new Date() } }
        );
        throw new AppError(`Model '${model}' is unavailable for key "${credential.label}". Choose another model in Settings → AI Providers.`, 422, "GROQ_MODEL_UNAVAILABLE");
      }

      if (kind === "provider_error" && !transientRetryUsed) {
        transientRetryUsed = true;
        lastError = new AppError(message, 502, "GROQ_PROVIDER_ERROR");
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }

      throw new AppError(kind === "bad_request" ? `Groq rejected the request: ${message}` : message, 502, kind === "bad_request" ? "GROQ_BAD_REQUEST" : "GROQ_PROVIDER_ERROR");
    }

    throw lastError ?? new AppError("Groq request failed", 502, "GROQ_PROVIDER_ERROR");
  }

  /** Marks the outcome of an already recorded usage event (e.g. the model returned invalid JSON). */
  async markUsageOutcome(eventId: string, outcome: UsageOutcome, errorCode?: string) {
    await GroqUsageEvent.updateOne({ _id: eventId }, { $set: { outcome, errorCode } });
  }

  private async selectCredential(
    userId: Id,
    excludedGroups: Set<string>,
    excludedCredentials: Set<string>
  ): Promise<{ credential: IGroqCredential; group: IQuotaGroup }> {
    const credentials = await GroqCredential.find({ userId, isActive: true, isValid: true }).select("+encryptedKey");
    const usable = credentials.filter((c) => !excludedCredentials.has(c._id.toString()) && !excludedGroups.has(c.quotaGroupId.toString()));

    if (credentials.length === 0) {
      throw new AppError(
        "No active Groq API key is configured. Add one in Settings → AI Providers.",
        412,
        "NO_GROQ_CREDENTIALS"
      );
    }

    const groupIds = Array.from(new Set(usable.map((c) => c.quotaGroupId.toString()))).map((id) => new mongoose.Types.ObjectId(id));
    const groups = await QuotaGroup.find({ _id: { $in: groupIds }, userId });
    const timeZone = await this.userTimeZone(userId);
    const windows = await this.usageWindows(groupIds, timeZone);
    const now = new Date();

    const evaluated = await Promise.all(
      groups.map(async (group) => {
        const model = usable.find((c) => c.quotaGroupId.equals(group._id))?.preferredModel;
        const evaluation = await this.refreshGroupStatus(group, windows.get(group._id.toString()) ?? EMPTY_WINDOW, now, effectiveLimits(group, model));
        return { id: group._id.toString(), group, evaluation, lastSelectedAt: group.lastSelectedAt };
      })
    );

    const ranked = rankGroups(evaluated);
    if (ranked.length === 0) {
      const resume = evaluated.map((g) => g.evaluation.resumeAt?.getTime()).filter((t): t is number => !!t);
      const retryAfter = resume.length ? Math.max(1, Math.ceil((Math.min(...resume) - now.getTime()) / 1000)) : undefined;
      throw new RateLimitError(
        "All configured Groq quota groups are at their limit (≥97%) or cooling down. Try again after the reset time, or add a key from a different Groq organization.",
        { retryAfter },
        "GROQ_QUOTA_EXHAUSTED"
      );
    }

    const chosen = ranked[0].group;
    const credential = usable
      .filter((c) => c.quotaGroupId.equals(chosen._id))
      .sort((a, b) => (a.lastUsedAt?.getTime() ?? 0) - (b.lastUsedAt?.getTime() ?? 0))[0];

    await QuotaGroup.updateOne({ _id: chosen._id }, { $set: { lastSelectedAt: now } });
    return { credential, group: chosen };
  }

  /** Re-evaluates a group and persists any status change (including recovery to ACTIVE). */
  private async refreshGroupStatus(group: IQuotaGroup, window: UsageWindow, now: Date, limits: ModelLimits): Promise<GroupEvaluation> {
    const dims = computeDimensions(group.providerSnapshot, limits, window, now);
    const evaluation = evaluateGroup({ status: group.status, resumeAt: group.resumeAt }, dims, now);

    const changed =
      evaluation.status !== group.status ||
      (evaluation.resumeAt?.getTime() ?? 0) !== (group.resumeAt?.getTime() ?? 0);
    if (changed) {
      group.status = evaluation.status;
      group.resumeAt = evaluation.resumeAt;
      group.statusReason = evaluation.reason;
      await QuotaGroup.updateOne(
        { _id: group._id },
        evaluation.status === "ACTIVE"
          ? { $set: { status: "ACTIVE" }, $unset: { resumeAt: 1, statusReason: 1 } }
          : { $set: { status: evaluation.status, resumeAt: evaluation.resumeAt, statusReason: evaluation.reason } }
      );
      if (evaluation.status === "NEAR_LIMIT") {
        logger.warn("Groq quota group near limit; pausing", { quotaGroupId: group._id.toString(), reason: evaluation.reason });
      }
    }
    return evaluation;
  }

  /** Records one Groq call: usage event with actual token counts, header snapshot, and status. */
  private async recordAttempt(
    userId: Id,
    credential: IGroqCredential,
    group: IQuotaGroup,
    model: string,
    purpose: string,
    res: GroqResponse<ChatCompletion>
  ): Promise<string> {
    const now = new Date();
    const usage = res.data?.usage;
    const kind = res.ok ? null : classifyGroqError(res.status, res.error?.code);

    const event = await GroqUsageEvent.create({
      userId,
      credentialId: credential._id,
      quotaGroupId: group._id,
      aiModel: model,
      purpose,
      promptTokens: usage?.prompt_tokens ?? 0,
      completionTokens: usage?.completion_tokens ?? 0,
      totalTokens: usage?.total_tokens ?? (usage?.prompt_tokens ?? 0) + (usage?.completion_tokens ?? 0),
      durationMs: res.durationMs,
      statusCode: res.status,
      outcome: kind ? outcomeFor(kind) : "success",
      errorCode: res.error?.code,
      endpoint: "/chat/completions",
      timestamp: now,
    });

    const set: Record<string, unknown> = {};
    if (res.rateLimit.present) {
      const rl = res.rateLimit;
      const snapshot: Record<string, unknown> = { observedAt: now, model };
      for (const key of [
        "requestsPerDayLimit",
        "requestsPerDayRemaining",
        "requestsPerDayResetAt",
        "tokensPerMinuteLimit",
        "tokensPerMinuteRemaining",
        "tokensPerMinuteResetAt",
      ] as const) {
        if (rl[key] !== undefined) snapshot[key] = rl[key];
      }
      for (const [k, v] of Object.entries(snapshot)) set[`providerSnapshot.${k}`] = v;
      Object.assign(group.providerSnapshot ?? (group.providerSnapshot = {}), snapshot);
    }

    if (kind === "rate_limited") {
      const until = cooldownUntil(now, res.rateLimit.retryAfterMs, [res.rateLimit.tokensPerMinuteResetAt, res.rateLimit.requestsPerDayResetAt]);
      Object.assign(set, { status: "COOLDOWN", resumeAt: until, statusReason: res.error?.message?.slice(0, 200) ?? "HTTP 429" });
      group.status = "COOLDOWN";
      group.resumeAt = until;
      logger.warn("Groq returned 429; quota group in cooldown", { quotaGroupId: group._id.toString(), until: until.toISOString() });
    }

    if (Object.keys(set).length > 0) await QuotaGroup.updateOne({ _id: group._id }, { $set: set });

    // Apply the 97% rule immediately with the fresh numbers.
    if (kind !== "rate_limited") {
      const windows = await this.usageWindows([group._id], await this.userTimeZone(userId));
      await this.refreshGroupStatus(group, windows.get(group._id.toString()) ?? EMPTY_WINDOW, now, effectiveLimits(group, model));
    }

    return event._id.toString();
  }

  private async recordFailure(
    userId: Id,
    credential: IGroqCredential,
    group: IQuotaGroup,
    model: string,
    purpose: string,
    outcome: UsageOutcome,
    statusCode: number,
    errorCode: string
  ) {
    await GroqUsageEvent.create({
      userId,
      credentialId: credential._id,
      quotaGroupId: group._id,
      aiModel: model,
      purpose,
      statusCode,
      outcome,
      errorCode,
      endpoint: "/chat/completions",
      timestamp: new Date(),
    });
    await GroqCredential.updateOne({ _id: credential._id }, { $set: { lastErrorAt: new Date() } });
  }

  private async userTimeZone(userId: Id): Promise<string> {
    const user = await User.findById(userId).select("timezone").lean();
    return user?.timezone || "UTC";
  }

  /**
   * Counters per quota group from recorded usage events: a rolling 60-second window, and the
   * current calendar day, which resets at 12:00 AM in the user's time zone.
   */
  private async usageWindows(groupIds: Id[], timeZone: string): Promise<Map<string, UsageWindow>> {
    if (groupIds.length === 0) return new Map();
    const now = new Date();
    const minuteAgo = new Date(now.getTime() - 60_000);
    const { start: dayStart, end: dayEnd } = dayBounds(now, timeZone);
    const since = dayStart < minuteAgo ? dayStart : minuteAgo;

    const rows = await GroqUsageEvent.aggregate<{
      _id: Id;
      requestsToday: number;
      tokensToday: number;
      requestsLastMinute: number;
      tokensLastMinute: number;
      oldestMinute: Date | null;
    }>([
      { $match: { quotaGroupId: { $in: groupIds }, timestamp: { $gte: since } } },
      {
        $group: {
          _id: "$quotaGroupId",
          requestsToday: { $sum: { $cond: [{ $gte: ["$timestamp", dayStart] }, 1, 0] } },
          tokensToday: { $sum: { $cond: [{ $gte: ["$timestamp", dayStart] }, "$totalTokens", 0] } },
          requestsLastMinute: { $sum: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, 1, 0] } },
          tokensLastMinute: { $sum: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, "$totalTokens", 0] } },
          oldestMinute: { $min: { $cond: [{ $gte: ["$timestamp", minuteAgo] }, "$timestamp", null] } },
        },
      },
    ]);

    const result = new Map<string, UsageWindow>(groupIds.map((id) => [id.toString(), { ...EMPTY_WINDOW, dayResetAt: dayEnd }]));
    for (const r of rows) {
      result.set(r._id.toString(), {
        requestsToday: r.requestsToday,
        tokensToday: r.tokensToday,
        requestsLastMinute: r.requestsLastMinute,
        tokensLastMinute: r.tokensLastMinute,
        minuteWindowResetAt: r.oldestMinute ? new Date(new Date(r.oldestMinute).getTime() + 60_000) : undefined,
        dayResetAt: dayEnd,
      });
    }
    return result;
  }

  // ───────────────────────────── Usage reporting ─────────────────────────────

  async getUsageOverview(userId: Id) {
    const now = new Date();
    const timeZone = await this.userTimeZone(userId);
    const { start: dayStart, end: dayEnd } = dayBounds(now, timeZone);
    const historyStart = new Date(dayStart.getTime() - 13 * 86_400_000);

    const [credentials, groups, today, history, recent, allTime] = await Promise.all([
      this.listCredentials(userId),
      QuotaGroup.find({ userId }).lean(),
      GroqUsageEvent.aggregate<{ requests: number; failed: number; promptTokens: number; completionTokens: number; totalTokens: number }>([
        { $match: { userId, timestamp: { $gte: dayStart } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } },
            promptTokens: { $sum: "$promptTokens" },
            completionTokens: { $sum: "$completionTokens" },
            totalTokens: { $sum: "$totalTokens" },
          },
        },
      ]),
      GroqUsageEvent.aggregate<{ _id: string; requests: number; failed: number; promptTokens: number; completionTokens: number }>([
        { $match: { userId, timestamp: { $gte: historyStart } } },
        {
          $group: {
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$timestamp", timezone: timeZone } },
            requests: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ["$outcome", "success"] }, 0, 1] } },
            promptTokens: { $sum: "$promptTokens" },
            completionTokens: { $sum: "$completionTokens" },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      GroqUsageEvent.find({ userId })
        .select("aiModel purpose promptTokens completionTokens totalTokens durationMs statusCode outcome errorCode timestamp credentialId")
        .sort({ timestamp: -1 })
        .limit(20)
        .lean(),
      GroqUsageEvent.aggregate<{ _id: Id; requests: number }>([{ $match: { userId } }, { $group: { _id: "$credentialId", requests: { $sum: 1 } } }]),
    ]);

    const windows = await this.usageWindows(groups.map((g) => g._id), timeZone);
    const byDay = new Map(history.map((h) => [h._id, h]));
    const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const days: Array<{ date: string; requests: number; failed: number; promptTokens: number; completionTokens: number }> = [];
    for (let i = 0; i < 14; i++) {
      const d = dayKey.format(new Date(historyStart.getTime() + i * 86_400_000 + 12 * 3_600_000));
      const h = byDay.get(d);
      days.push({ date: d, requests: h?.requests ?? 0, failed: h?.failed ?? 0, promptTokens: h?.promptTokens ?? 0, completionTokens: h?.completionTokens ?? 0 });
    }

    const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
    const requestsByCredential = new Map(allTime.map((a) => [a._id.toString(), a.requests]));
    const credentialLabel = new Map(credentials.map((c) => [c.id, c.label]));

    const keys = credentials.map((c, index) => {
      const g = groupById.get(c.quotaGroupId);
      const window = windows.get(c.quotaGroupId) ?? { ...EMPTY_WINDOW, dayResetAt: dayEnd };
      const configured = g?.configuredLimits ?? {};
      const limits = g ? effectiveLimits(g, c.preferredModel) : defaultLimitsFor(c.preferredModel);
      const dims: DimensionUsage[] = computeDimensions(g?.providerSnapshot, limits, window, now);
      return {
        ...c,
        index,
        usable: c.state === "ACTIVE",
        groupName: g?.name ?? c.organizationName,
        sharedWith: credentials.filter((o) => o.quotaGroupId === c.quotaGroupId).length - 1,
        limitsSource: {
          requestsPerMinute: configured.requestsPerMinute ? "configured" : "default",
          requestsPerDay: configured.requestsPerDay ? "configured" : "default",
          tokensPerMinute: configured.tokensPerMinute ? "configured" : "default",
          tokensPerDay: configured.tokensPerDay ? "configured" : "default",
        },
        limits,
        dimensions: dims.map((d) => ({ ...d, remaining: remainingBeforeCutoff(d) })),
        statusReason: g?.statusReason,
        providerSnapshot: g?.providerSnapshot?.observedAt ? g.providerSnapshot : null,
        requestsAllTime: requestsByCredential.get(c.id) ?? 0,
      };
    });

    // Capacity left, counting each quota group once (keys from one organization share it).
    const seenGroups = new Set<string>();
    let requestsLeftToday = 0;
    let tokensLeftToday = 0;
    let requestsLeftThisMinute = 0;
    for (const k of keys) {
      if (!k.usable || seenGroups.has(k.quotaGroupId)) continue;
      seenGroups.add(k.quotaGroupId);
      const local = (dim: string) => k.dimensions.find((d) => d.dimension === dim && d.source === "estimated");
      requestsLeftToday += local("requestsPerDay")?.remaining ?? 0;
      tokensLeftToday += local("tokensPerDay")?.remaining ?? 0;
      requestsLeftThisMinute += local("requestsPerMinute")?.remaining ?? 0;
    }

    return {
      generatedAt: now,
      timeZone,
      dayResetsAt: dayEnd,
      cutoffPercent: 97,
      overview: {
        configured: credentials.length,
        healthy: credentials.filter((c) => c.state === "ACTIVE").length,
        nearLimit: credentials.filter((c) => c.state === "NEAR_LIMIT").length,
        cooldown: credentials.filter((c) => c.state === "COOLDOWN").length,
        invalid: credentials.filter((c) => c.state === "INVALID").length,
        disabled: credentials.filter((c) => c.state === "DISABLED").length,
        requestsLeftToday,
        tokensLeftToday,
        requestsLeftThisMinute,
      },
      today: today[0] ?? { requests: 0, failed: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      keys,
      history: days,
      recentEvents: recent.map((e) => ({
        id: e._id.toString(),
        timestamp: e.timestamp,
        model: e.aiModel,
        purpose: e.purpose,
        credentialLabel: credentialLabel.get(e.credentialId.toString()) ?? "Deleted key",
        promptTokens: e.promptTokens,
        completionTokens: e.completionTokens,
        totalTokens: e.totalTokens,
        durationMs: e.durationMs,
        statusCode: e.statusCode,
        outcome: e.outcome,
        errorCode: e.errorCode,
      })),
    };
  }
}

/** User-entered limits override the model defaults field by field. */
export function effectiveLimits(group: Pick<IQuotaGroup, "configuredLimits">, model?: string): ModelLimits {
  const d = defaultLimitsFor(model);
  const c = group.configuredLimits ?? {};
  return {
    requestsPerMinute: c.requestsPerMinute || d.requestsPerMinute,
    requestsPerDay: c.requestsPerDay || d.requestsPerDay,
    tokensPerMinute: c.tokensPerMinute || d.tokensPerMinute,
    tokensPerDay: c.tokensPerDay || d.tokensPerDay,
  };
}

export const groqService = new GroqService();
