import type mongoose from "mongoose";
import type { ConnectionStatus } from "@/infrastructure/database/models/GroqCredential";
import type { ChatMessage, ToolCall, ToolDefinition } from "@/modules/groq/groq-client";
import type { ParsedRateLimit } from "@/modules/groq/rate-limit-headers";

export type Id = mongoose.Types.ObjectId;

export const GROQ_KEY_PATTERN = /^gsk_[A-Za-z0-9]{20,}$/;

/** Most keys tried for one generation (first choice + failovers). */
export const MAX_KEY_ATTEMPTS = 4;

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
  /** What triggered the call, e.g. `progress:enrich`. Recorded with usage; never the prompt. */
  purpose: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  json?: boolean;
  tools?: ToolDefinition[];
  toolChoice?: "auto" | "none" | "required";
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface GenerationResult {
  content: string;
  toolCalls: ToolCall[];
  finishReason: string | null;
  model: string;
  credentialId: string;
  quotaGroupId: string;
  usage: TokenUsage;
  usageEventId: string;
  /** Number of Groq calls made (1 = first key succeeded). */
  attempts: number;
}

export interface ConnectionTestResult {
  status: ConnectionStatus;
  message: string;
  model?: string;
  modelsAvailable: number;
  latencyMs?: number;
  rateLimit?: Omit<ParsedRateLimit, "present">;
}

export type CredentialState = "ACTIVE" | "NEAR_LIMIT" | "COOLDOWN" | "INVALID" | "DISABLED";

/** What the browser may see about a key: never the key itself or its ciphertext. */
export interface CredentialView {
  id: string;
  label: string;
  maskedKey: string;
  organizationName: string;
  quotaGroupId: string;
  quotaGroupName?: string;
  preferredModel: string;
  availableModels: string[];
  modelsFetchedAt?: Date;
  isActive: boolean;
  isValid: boolean;
  connectionStatus: ConnectionStatus;
  connectionMessage?: string;
  lastTestedAt?: Date;
  lastUsedAt?: Date;
  state: CredentialState;
  resumeAt?: Date;
  cooldownReason?: string;
  createdAt: Date;
}
