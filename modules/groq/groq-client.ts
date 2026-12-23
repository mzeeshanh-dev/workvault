import "server-only";
import { env } from "@/lib/config/env";
import { ParsedRateLimit, parseRateLimitHeaders } from "@/modules/groq/rate-limit-headers";

/**
 * Minimal HTTP client for Groq's OpenAI-compatible API.
 *
 * Used instead of `groq-sdk` so that WorkVault (a) sees every rate-limit header, (b) controls
 * retries itself — the SDK silently retries 429s, which would hide them from quota routing —
 * and (c) enforces its own timeout.
 */

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatCompletionRequest {
  model: string;
  messages: ChatMessage[];
  max_completion_tokens: number;
  temperature?: number;
  response_format?: { type: "json_object" };
}

export interface ChatCompletion {
  id: string;
  model: string;
  choices: Array<{ index: number; finish_reason: string | null; message: { role: string; content: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
}

export interface GroqModel {
  id: string;
  object?: string;
  owned_by?: string;
  active?: boolean;
  context_window?: number;
}

export interface GroqApiError {
  message: string;
  code?: string;
  type?: string;
}

export interface GroqResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: GroqApiError;
  rateLimit: ParsedRateLimit;
  durationMs: number;
}

export class GroqNetworkError extends Error {
  constructor(message: string, public readonly timedOut: boolean) {
    super(message);
    this.name = "GroqNetworkError";
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export class GroqClient {
  constructor(
    private readonly options: { baseUrl?: string; timeoutMs?: number; fetchImpl?: FetchLike } = {}
  ) {}

  private get baseUrl() {
    return this.options.baseUrl ?? env.groqApiBaseUrl;
  }

  private get timeoutMs() {
    return this.options.timeoutMs ?? env.groqTimeoutMs;
  }

  private get fetchImpl(): FetchLike {
    return this.options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async listModels(apiKey: string): Promise<GroqResponse<{ data: GroqModel[] }>> {
    return this.request<{ data: GroqModel[] }>(apiKey, "GET", "/models");
  }

  async chatCompletion(apiKey: string, body: ChatCompletionRequest): Promise<GroqResponse<ChatCompletion>> {
    return this.request<ChatCompletion>(apiKey, "POST", "/chat/completions", body);
  }

  private async request<T>(apiKey: string, method: "GET" | "POST", path: string, body?: unknown): Promise<GroqResponse<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();

    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
        cache: "no-store",
      });
    } catch (err) {
      const timedOut = controller.signal.aborted;
      throw new GroqNetworkError(timedOut ? `Groq did not respond within ${this.timeoutMs} ms` : "Could not reach Groq", timedOut);
    } finally {
      clearTimeout(timer);
    }

    const durationMs = Date.now() - started;
    const rateLimit = parseRateLimitHeaders(res.headers);
    const text = await res.text().catch(() => "");
    let json: unknown = undefined;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (res.ok) {
      return { ok: true, status: res.status, data: json as T, rateLimit, durationMs };
    }

    const errorBody = (json as { error?: GroqApiError } | undefined)?.error;
    return {
      ok: false,
      status: res.status,
      error: {
        message: errorBody?.message?.slice(0, 500) || `Groq returned HTTP ${res.status}`,
        code: errorBody?.code,
        type: errorBody?.type,
      },
      rateLimit,
      durationMs,
    };
  }
}

/** Models that cannot be used for text chat completions (speech, TTS, safety classifiers). */
export function isChatModel(id: string): boolean {
  return !/(whisper|tts|playai|guard|prompt-guard|distil-whisper|orpheus)/i.test(id);
}
