import "server-only";
import { GroqCredential, IGroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { QuotaGroup, IQuotaGroup } from "@/infrastructure/database/models/QuotaGroup";
import type { UsageOutcome } from "@/infrastructure/database/models/GroqUsageEvent";
import { decrypt } from "@/lib/crypto/encryption";
import { AppError, RateLimitError, ServiceUnavailableError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { ChatCompletion, GroqClient, GroqNetworkError, GroqResponse } from "@/modules/groq/groq-client";
import { FORBIDDEN_COOLDOWN_MS, classifyGroqError, transientCooldownMs } from "@/modules/groq/quota-policy";
import { GroqUsageService, groqUsageService } from "@/modules/groq/groq-usage.service";
import { KeyRotator, RotationCandidate, earliestRecovery, keyRotator, rotationOrder } from "@/modules/groq/key-rotation";
import { GenerationRequest, GenerationResult, Id, MAX_KEY_ATTEMPTS } from "@/modules/groq/groq.types";
import { ModelCapability, bestAvailableModel, isCapabilityError, selectModel } from "@/modules/groq/model-catalog";

type Candidate = RotationCandidate & { credential: IGroqCredential; group: IQuotaGroup };

/** How one failed call affects the request: try the next key, or stop. */
type FailureDecision = { next: true; error: AppError } | { next: false; error: AppError };

/**
 * Sends chat completions with the user's own Groq keys.
 *
 * Selection is round-robin over the user's keys (in creation order) using an atomic MongoDB
 * counter, skipping keys that are disabled, invalid, cooling down, or whose quota group is at
 * ≥97% of a known limit. On failure:
 *
 * - 429           → the key and its quota group cool down (Retry-After / reset headers); next key
 * - 401           → the key is marked invalid until a successful re-test; next key
 * - 403           → model-permission codes: model unavailable for that key; otherwise a 15-minute
 *                   key cooldown (access problem, not necessarily an invalid key); next key
 * - 5xx / network → exponential key cooldown; next key (one same-key retry when it is the only key)
 * - other 4xx     → returned to the caller (another key would fail the same way)
 *
 * At most MAX_KEY_ATTEMPTS calls are made per request, so failures never loop or multiply cost.
 */
export class GroqGateway {
  constructor(
    private readonly client: GroqClient = new GroqClient(),
    private readonly usage: GroqUsageService = groqUsageService,
    private readonly rotator: KeyRotator = keyRotator
  ) {}

  async generate(userId: Id, request: GenerationRequest): Promise<GenerationResult> {
    const candidates = await this.loadCandidates(userId);
    const now = new Date();
    const turn = await this.rotator.nextTurn(userId);
    const order = rotationOrder(candidates, turn, now);

    if (order.length === 0) {
      const retryAt = earliestRecovery(candidates, now);
      throw new RateLimitError(
        "All of your Groq keys are currently unavailable (cooling down, near their quota, invalid or disabled). " +
          (retryAt ? "Try again after the cooldown, or add a key from another Groq account." : "Re-test or re-enable a key in Settings → AI Providers."),
        { retryAfter: retryAt ? Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 1000)) : undefined },
        "GROQ_ALL_KEYS_UNAVAILABLE"
      );
    }

    // A lone key gets one same-key retry for transient errors; with more keys we fail over instead.
    const plan: Candidate[] = order.length === 1 ? [order[0], order[0]] : order.slice(0, MAX_KEY_ATTEMPTS);
    let lastError: AppError | null = null;

    for (let attempt = 0; attempt < plan.length; attempt++) {
      const candidate = plan[attempt];
      if (attempt > 0 && order.length === 1 && !this.isTransient(lastError)) break;
      if (attempt > 0 && order.length === 1) await new Promise((r) => setTimeout(r, 400));

      const outcome = await this.attempt(userId, candidate, request, attempt);
      if ("result" in outcome) return outcome.result;
      lastError = outcome.decision.error;
      if (!outcome.decision.next) throw lastError;
    }

    throw lastError ?? new AppError("Groq request failed", 502, "GROQ_PROVIDER_ERROR");
  }

  /** Marks the outcome of an already recorded usage event (e.g. the model returned invalid JSON). */
  async markUsageOutcome(eventId: string, outcome: UsageOutcome, errorCode?: string) {
    await this.usage.markOutcome(eventId, outcome, errorCode);
  }

  private isTransient(err: AppError | null): boolean {
    return !!err && (err.code === "GROQ_UNREACHABLE" || err.code === "GROQ_PROVIDER_ERROR");
  }

  /** The user's keys in stable creation order, with their quota groups evaluated against the 97% rule. */
  private async loadCandidates(userId: Id): Promise<Candidate[]> {
    const credentials = await GroqCredential.find({ userId }).select("+encryptedKey").sort({ createdAt: 1, _id: 1 });
    if (!credentials.some((c) => c.isActive)) {
      throw new AppError("No active Groq API key is configured. Add one in Settings → AI Providers.", 412, "NO_GROQ_CREDENTIALS");
    }

    const groups = await QuotaGroup.find({ userId, _id: { $in: credentials.map((c) => c.quotaGroupId) } });
    const modelByGroup = new Map<string, string>();
    for (const c of credentials) if (!modelByGroup.has(c.quotaGroupId.toString())) modelByGroup.set(c.quotaGroupId.toString(), c.preferredModel);
    const evaluations = await this.usage.evaluateGroups(userId, groups, modelByGroup);
    const groupById = new Map(groups.map((g) => [g._id.toString(), g]));

    return credentials.flatMap((credential) => {
      const group = groupById.get(credential.quotaGroupId.toString());
      if (!group) return [];
      const evaluation = evaluations.get(group._id.toString());
      return [
        {
          id: credential._id.toString(),
          isActive: credential.isActive,
          isValid: credential.isValid,
          cooldownUntil: credential.cooldownUntil,
          groupStatus: evaluation?.status ?? group.status,
          groupResumeAt: evaluation?.resumeAt ?? group.resumeAt,
          credential,
          group,
        },
      ];
    });
  }

  private async attempt(
    userId: Id,
    { credential, group }: Candidate,
    request: GenerationRequest,
    attempt: number
  ): Promise<{ result: GenerationResult } | { decision: FailureDecision }> {
    const needs: ModelCapability[] = [...(request.json ? (["json"] as const) : []), ...(request.tools?.length ? (["tools"] as const) : [])];
    const model = selectModel(credential.preferredModel, credential.availableModels ?? [], needs);
    let apiKey: string;
    try {
      apiKey = decrypt(credential.encryptedKey);
    } catch {
      logger.error("Groq key could not be decrypted", { credentialId: credential._id.toString() });
      return { decision: { next: true, error: new AppError("A stored Groq key could not be decrypted.", 500, "GROQ_KEY_UNREADABLE") } };
    }

    const send = (m: string) =>
      this.client.chatCompletion(apiKey, {
        model: m,
        messages: request.messages,
        max_completion_tokens: request.maxTokens,
        temperature: request.temperature ?? 0.3,
        ...(request.json ? { response_format: { type: "json_object" as const } } : {}),
        ...(request.tools?.length ? { tools: request.tools, tool_choice: request.toolChoice ?? "auto", parallel_tool_calls: true } : {}),
      });

    let res: GroqResponse<ChatCompletion>;
    try {
      res = await send(model);
      // The model cannot do JSON mode / tools (e.g. a new small model): retry once on the same key
      // with the best capable model it has, instead of failing the user's request.
      const fallback = bestAvailableModel(credential.availableModels ?? []);
      if (!res.ok && res.status === 400 && needs.length && isCapabilityError(res.error?.message) && fallback && fallback !== model) {
        await this.usage.recordAttempt({ userId, credential, group, model, purpose: request.purpose, res, attempt });
        res = await send(fallback);
        return this.finish(userId, credential, group, request, res, fallback, attempt);
      }
    } catch (err) {
      if (!(err instanceof GroqNetworkError)) throw err;
      await this.usage.recordNetworkFailure({ userId, credential, group, model, purpose: request.purpose, timedOut: err.timedOut, attempt });
      await this.applyTransientCooldown(credential, err.timedOut ? "Timed out" : "Network error");
      return { decision: { next: true, error: new ServiceUnavailableError(err.message, "GROQ_UNREACHABLE") } };
    }

    return this.finish(userId, credential, group, request, res, model, attempt);
  }

  private async finish(
    userId: Id,
    credential: IGroqCredential,
    group: IQuotaGroup,
    request: GenerationRequest,
    res: GroqResponse<ChatCompletion>,
    model: string,
    attempt: number
  ): Promise<{ result: GenerationResult } | { decision: FailureDecision }> {
    const usageEventId = await this.usage.recordAttempt({ userId, credential, group, model, purpose: request.purpose, res, attempt });

    if (res.ok && res.data) {
      await GroqCredential.updateOne(
        { _id: credential._id },
        { $set: { lastUsedAt: new Date(), connectionStatus: "CONNECTED", consecutiveFailures: 0 }, $unset: { cooldownUntil: 1, cooldownReason: 1 } }
      );
      const choice = res.data.choices?.[0];
      return {
        result: {
          content: choice?.message?.content ?? "",
          toolCalls: choice?.message?.tool_calls ?? [],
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
          attempts: attempt + 1,
        },
      };
    }

    return { decision: await this.handleFailure(credential, res, model) };
  }

  private async handleFailure(credential: IGroqCredential, res: GroqResponse<ChatCompletion>, model: string): Promise<FailureDecision> {
    const kind = classifyGroqError(res.status, res.error?.code);
    const message = res.error?.message ?? `Groq returned HTTP ${res.status}`;
    const now = new Date();

    switch (kind) {
      case "rate_limited": {
        const until = this.usage.rateLimitCooldown(res, now);
        await GroqCredential.updateOne(
          { _id: credential._id },
          { $set: { cooldownUntil: until, cooldownReason: "Rate limited (429)", connectionStatus: "RATE_LIMITED", lastErrorAt: now } }
        );
        const retryAfter = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
        return { next: true, error: new RateLimitError("Groq rate limit reached for your keys.", { retryAfter }, "GROQ_RATE_LIMITED") };
      }
      case "invalid_key":
        await GroqCredential.updateOne(
          { _id: credential._id },
          { $set: { isValid: false, connectionStatus: "INVALID_API_KEY", connectionMessage: message, lastErrorAt: now } }
        );
        return { next: true, error: new AppError("A Groq API key was rejected (401) and has been paused until you re-test it.", 502, "GROQ_INVALID_KEY") };
      case "forbidden":
        await GroqCredential.updateOne(
          { _id: credential._id },
          {
            $set: {
              cooldownUntil: new Date(now.getTime() + FORBIDDEN_COOLDOWN_MS),
              cooldownReason: "Access denied (403)",
              connectionStatus: "FORBIDDEN",
              connectionMessage: message,
              lastErrorAt: now,
            },
          }
        );
        return { next: true, error: new AppError("Groq denied access for a key (403). It is paused for 15 minutes.", 502, "GROQ_FORBIDDEN") };
      case "model_error":
        await GroqCredential.updateOne(
          { _id: credential._id },
          { $set: { connectionStatus: "MODEL_UNAVAILABLE", connectionMessage: message, lastErrorAt: now } }
        );
        // Another key may be configured with a different, available model.
        return {
          next: true,
          error: new AppError(`Model '${model}' is unavailable for key "${credential.label}". Choose another model in Settings → AI Providers.`, 422, "GROQ_MODEL_UNAVAILABLE"),
        };
      case "provider_error":
        await this.applyTransientCooldown(credential, `Groq error ${res.status}`);
        return { next: true, error: new AppError(message, 502, "GROQ_PROVIDER_ERROR") };
      default:
        return { next: false, error: new AppError(`Groq rejected the request: ${message}`, 502, res.error?.code === "tool_use_failed" ? "GROQ_TOOL_USE_FAILED" : "GROQ_BAD_REQUEST") };
    }
  }

  private async applyTransientCooldown(credential: IGroqCredential, reason: string) {
    const failures = (credential.consecutiveFailures ?? 0) + 1;
    await GroqCredential.updateOne(
      { _id: credential._id },
      {
        $inc: { consecutiveFailures: 1 },
        $set: { cooldownUntil: new Date(Date.now() + transientCooldownMs(failures)), cooldownReason: reason, lastErrorAt: new Date() },
      }
    );
  }
}

export const groqGateway = new GroqGateway();
