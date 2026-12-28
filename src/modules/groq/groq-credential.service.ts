import "server-only";
import crypto from "crypto";
import { GroqCredential, IGroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { QuotaGroup, IQuotaGroup, IConfiguredLimits } from "@/infrastructure/database/models/QuotaGroup";
import { encrypt, decrypt, maskSecret } from "@/lib/crypto/encryption";
import { AppError, ConflictError, NotFoundError, ServiceUnavailableError, ValidationError } from "@/lib/errors";
import { env } from "@/lib/config/env";
import { logger } from "@/lib/logger";
import { bestAvailableModel } from "@/modules/groq/model-catalog";
import { ChatCompletion, GroqClient, GroqModel, GroqNetworkError, GroqResponse, isChatModel } from "@/modules/groq/groq-client";
import { classifyGroqError } from "@/modules/groq/quota-policy";
import { GroqUsageService, groqUsageService } from "@/modules/groq/groq-usage.service";
import { toCredentialViews } from "@/modules/groq/groq-credential.view";
import {
  AddCredentialInput,
  ConnectionTestResult,
  CredentialView,
  GROQ_KEY_PATTERN,
  Id,
  UpdateCredentialInput,
} from "@/modules/groq/groq.types";

function normalizeOrg(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "default";
}

function fingerprint(apiKey: string): string {
  return crypto.createHash("sha256").update(apiKey).digest("hex");
}

function chatModels(res: GroqResponse<{ data: GroqModel[] }>): string[] {
  return (res.data?.data ?? []).filter((m) => m.active !== false && isChatModel(m.id)).map((m) => m.id).sort();
}

/**
 * A user's own Groq keys: add (encrypted with AES-256-GCM), rename, enable/disable, verify,
 * delete. Every query is scoped by `userId`, so one user can never read or use another's keys.
 */
export class GroqCredentialService {
  constructor(
    private readonly client: GroqClient = new GroqClient(),
    private readonly usage: GroqUsageService = groqUsageService
  ) {}

  /** Stores a new key and immediately runs a connection test. A key Groq rejects as invalid is never stored. */
  async addCredential(userId: Id, input: AddCredentialInput) {
    const apiKey = input.apiKey.trim();
    if (!GROQ_KEY_PATTERN.test(apiKey)) {
      throw new ValidationError("That does not look like a Groq API key (expected 'gsk_' followed by letters and digits).");
    }

    const keyFingerprint = fingerprint(apiKey);
    if (await GroqCredential.exists({ userId, keyFingerprint })) {
      throw new ConflictError("This API key is already configured", "DUPLICATE_CREDENTIAL");
    }

    // Only a definite rejection blocks saving; a network problem still lets the user save and test later.
    let models: string[] = [];
    let modelsFetched = false;
    try {
      const res = await this.client.listModels(apiKey);
      if (!res.ok && classifyGroqError(res.status, res.error?.code) === "invalid_key") {
        throw new ValidationError("Groq rejected this API key (invalid or revoked).");
      }
      if (res.ok && res.data?.data) {
        models = chatModels(res);
        modelsFetched = true;
      }
    } catch (err) {
      if (!(err instanceof GroqNetworkError)) throw err;
    }

    const preferredModel =
      input.preferredModel?.trim() || (models.includes(env.groqDefaultModel) ? env.groqDefaultModel : bestAvailableModel(models) ?? models[0]) || env.groqDefaultModel;

    // Without an explicit organization each key gets its own quota group (typical: one key per Groq account).
    const organizationName = input.organizationName?.trim() || input.label.trim() || `Key ${maskSecret(apiKey).slice(-4)}`;
    const group = await this.ensureQuotaGroup(userId, organizationName);

    let credential: IGroqCredential;
    try {
      credential = await GroqCredential.create({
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
    } catch (err) {
      if ((err as { code?: number }).code === 11000) throw new ConflictError("This API key is already configured", "DUPLICATE_CREDENTIAL");
      throw err;
    }

    const test = await this.testCredential(userId, credential._id);
    logger.info("Groq credential added", { userId: userId.toString(), credentialId: credential._id.toString(), status: test.status });
    return { credential: await this.getCredential(userId, credential._id), test };
  }

  async listCredentials(userId: Id): Promise<CredentialView[]> {
    const [credentials, groups] = await Promise.all([
      GroqCredential.find({ userId }).sort({ createdAt: 1, _id: 1 }).lean(),
      QuotaGroup.find({ userId }).select("name status statusReason resumeAt").lean(),
    ]);
    return toCredentialViews(credentials, groups);
  }

  async getCredential(userId: Id, credentialId: Id): Promise<CredentialView> {
    const found = (await this.listCredentials(userId)).find((c) => c.id === credentialId.toString());
    if (!found) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");
    return found;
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
    const group = await QuotaGroup.findOneAndUpdate({ _id: groupId, userId }, { $set: { configuredLimits: limits } }, { returnDocument: "after", runValidators: true }).lean();
    if (!group) throw new NotFoundError("Quota group not found", "QUOTA_GROUP_NOT_FOUND");
    return { id: group._id.toString(), configuredLimits: group.configuredLimits };
  }

  /**
   * Real connection test: lists models (validates the key) and sends a 1-token completion to the
   * preferred model (validates model access, captures rate-limit headers). A passing test also
   * clears any key-level cooldown, which is how a user re-validates a key after a 401/403.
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
    if (result.status === "CONNECTED") {
      credential.cooldownUntil = undefined;
      credential.cooldownReason = undefined;
      credential.consecutiveFailures = 0;
    }
    await credential.save();
    return result;
  }

  private async runConnectionTest(userId: Id, credential: IGroqCredential): Promise<ConnectionTestResult> {
    let apiKey: string;
    try {
      apiKey = decrypt(credential.encryptedKey);
    } catch {
      return { status: "CONFIGURATION_MISSING", message: "The server cannot decrypt this key (encryption key missing or rotated).", modelsAvailable: 0 };
    }

    let modelsRes: GroqResponse<{ data: GroqModel[] }>;
    try {
      modelsRes = await this.client.listModels(apiKey);
    } catch (err) {
      return { status: "NETWORK_ERROR", message: (err as Error).message, modelsAvailable: credential.availableModels.length };
    }

    if (!modelsRes.ok) {
      const kind = classifyGroqError(modelsRes.status, modelsRes.error?.code);
      if (kind === "invalid_key") return { status: "INVALID_API_KEY", message: "Groq rejected this API key.", modelsAvailable: 0 };
      if (kind === "forbidden") return { status: "FORBIDDEN", message: modelsRes.error?.message ?? "Groq denied access for this key.", modelsAvailable: 0 };
      if (kind === "rate_limited") return { status: "RATE_LIMITED", message: "Groq is rate limiting this organization.", modelsAvailable: credential.availableModels.length };
      return { status: "PROVIDER_ERROR", message: modelsRes.error?.message ?? "Groq returned an error.", modelsAvailable: credential.availableModels.length };
    }

    const models = chatModels(modelsRes);
    credential.availableModels = models;
    credential.modelsFetchedAt = new Date();

    if (!models.includes(credential.preferredModel)) {
      return {
        status: "MODEL_UNAVAILABLE",
        message: `Model '${credential.preferredModel}' is not available to this key. Choose one of the ${models.length} available models.`,
        modelsAvailable: models.length,
      };
    }

    let res: GroqResponse<ChatCompletion>;
    try {
      res = await this.client.chatCompletion(apiKey, {
        model: credential.preferredModel,
        messages: [{ role: "user", content: "Reply with OK." }],
        max_completion_tokens: 1,
        temperature: 0,
      });
    } catch (err) {
      return { status: "NETWORK_ERROR", message: (err as Error).message, modelsAvailable: models.length };
    }

    const group = await QuotaGroup.findById(credential.quotaGroupId);
    if (group) await this.usage.recordAttempt({ userId, credential, group, model: credential.preferredModel, purpose: "connection_test", res, attempt: 0 });

    const { present: _present, ...rateLimit } = res.rateLimit;
    void _present;
    if (res.ok) {
      return { status: "CONNECTED", message: "Connected to Groq.", model: credential.preferredModel, modelsAvailable: models.length, latencyMs: res.durationMs, rateLimit };
    }

    const kind = classifyGroqError(res.status, res.error?.code);
    const status =
      kind === "invalid_key"
        ? "INVALID_API_KEY"
        : kind === "forbidden"
          ? "FORBIDDEN"
          : kind === "rate_limited"
            ? "RATE_LIMITED"
            : kind === "model_error"
              ? "MODEL_UNAVAILABLE"
              : "PROVIDER_ERROR";
    return { status, message: res.error?.message ?? `Groq returned HTTP ${res.status}`, model: credential.preferredModel, modelsAvailable: models.length, latencyMs: res.durationMs, rateLimit };
  }

  async refreshModels(userId: Id, credentialId: Id) {
    const credential = await GroqCredential.findOne({ _id: credentialId, userId }).select("+encryptedKey");
    if (!credential) throw new NotFoundError("Credential not found", "CREDENTIAL_NOT_FOUND");

    let res: GroqResponse<{ data: GroqModel[] }>;
    try {
      res = await this.client.listModels(decrypt(credential.encryptedKey));
    } catch (err) {
      if (err instanceof GroqNetworkError) throw new ServiceUnavailableError(err.message, "GROQ_UNREACHABLE");
      throw err;
    }
    if (!res.ok) {
      throw new AppError(res.error?.message ?? "Groq returned an error", res.status === 401 ? 400 : 502, "GROQ_MODELS_FAILED");
    }

    credential.availableModels = chatModels(res);
    credential.modelsFetchedAt = new Date();
    await credential.save();
    return { models: credential.availableModels, preferredModel: credential.preferredModel };
  }

  private async ensureQuotaGroup(userId: Id, organizationName: string): Promise<IQuotaGroup> {
    const organizationId = normalizeOrg(organizationName);
    const upsert = () =>
      QuotaGroup.findOneAndUpdate(
        { userId, organizationId },
        { $setOnInsert: { userId, organizationId, name: organizationName.trim() || "Default Organization", status: "ACTIVE" } },
        { upsert: true, returnDocument: "after" }
      );
    try {
      return (await upsert()) as IQuotaGroup;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return (await upsert()) as IQuotaGroup;
      throw err;
    }
  }

  private async removeGroupIfEmpty(userId: Id, groupId: Id) {
    if (!(await GroqCredential.exists({ userId, quotaGroupId: groupId }))) {
      await QuotaGroup.deleteOne({ _id: groupId, userId });
    }
  }
}

export const groqCredentialService = new GroqCredentialService();
