/**
 * Programmable stand-in for Groq's HTTP API, injected via GroqClient's `fetchImpl`.
 * This is a MOCKED provider: it verifies WorkVault's handling of Groq responses, not Groq itself.
 */

export interface FakeCall {
  path: string;
  apiKey: string;
  body?: {
    model?: string;
    max_completion_tokens?: number;
    messages?: Array<{ role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string }>;
    tools?: Array<{ function: { name: string } }>;
    tool_choice?: string;
  };
}

export interface FakeReply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
  networkError?: boolean;
}

type Responder = (call: FakeCall) => FakeReply;

export const MODELS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "whisper-large-v3"];

export function rateHeaders(opts: { rpdLimit?: number; rpdRemaining?: number; tpmLimit?: number; tpmRemaining?: number } = {}) {
  return {
    "x-ratelimit-limit-requests": String(opts.rpdLimit ?? 1000),
    "x-ratelimit-remaining-requests": String(opts.rpdRemaining ?? 999),
    "x-ratelimit-reset-requests": "1h0m0s",
    "x-ratelimit-limit-tokens": String(opts.tpmLimit ?? 6000),
    "x-ratelimit-remaining-tokens": String(opts.tpmRemaining ?? 5900),
    "x-ratelimit-reset-tokens": "10s",
  };
}

export function completion(content: string, usage = { prompt_tokens: 42, completion_tokens: 17 }, finishReason = "stop"): FakeReply {
  return {
    status: 200,
    headers: rateHeaders(),
    body: {
      id: "chatcmpl-test",
      model: "llama-3.3-70b-versatile",
      choices: [{ index: 0, finish_reason: finishReason, message: { role: "assistant", content } }],
      usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens },
    },
  };
}

/** A completion that requests tool calls (OpenAI-compatible shape, as Groq returns it). */
export function toolCalls(calls: Array<{ name: string; args: unknown; id?: string }>): FakeReply {
  return {
    status: 200,
    headers: rateHeaders(),
    body: {
      id: "chatcmpl-tools",
      model: "llama-3.3-70b-versatile",
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: calls.map((c, i) => ({ id: c.id ?? `call_${i + 1}`, type: "function", function: { name: c.name, arguments: typeof c.args === "string" ? c.args : JSON.stringify(c.args) } })),
          },
        },
      ],
      usage: { prompt_tokens: 120, completion_tokens: 20, total_tokens: 140 },
    },
  };
}

export class FakeGroq {
  calls: FakeCall[] = [];
  private chat = new Map<string, Responder>();
  private models = new Map<string, Responder>();

  /** Default: every key valid, models listed, completions succeed. */
  onChat(apiKey: string, responder: Responder) {
    this.chat.set(apiKey, responder);
    return this;
  }

  onModels(apiKey: string, responder: Responder) {
    this.models.set(apiKey, responder);
    return this;
  }

  chatCalls(apiKey?: string) {
    return this.calls.filter((c) => c.path.endsWith("/chat/completions") && (!apiKey || c.apiKey === apiKey));
  }

  reset() {
    this.calls = [];
  }

  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const path = new URL(url).pathname;
    const apiKey = String((init.headers as Record<string, string>).Authorization ?? "").replace("Bearer ", "");
    const call: FakeCall = { path, apiKey, body: init.body ? JSON.parse(String(init.body)) : undefined };
    this.calls.push(call);

    let reply: FakeReply;
    if (path.endsWith("/models")) {
      reply = this.models.get(apiKey)?.(call) ?? { status: 200, body: { data: MODELS.map((id) => ({ id, active: true })) } };
    } else {
      reply = this.chat.get(apiKey)?.(call) ?? completion('{"result":"ok"}');
    }

    if (reply.networkError) throw new TypeError("fetch failed");
    return new Response(reply.body === undefined ? "" : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "content-type": "application/json", ...(reply.headers ?? {}) },
    });
  };
}

export const groqError = (status: number, code: string, message = code, headers: Record<string, string> = {}): FakeReply => ({
  status,
  headers,
  body: { error: { message, type: "invalid_request_error", code } },
});
