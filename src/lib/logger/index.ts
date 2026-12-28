type LogLevel = "debug" | "info" | "warn" | "error";

interface LogPayload {
  level: LogLevel;
  message: string;
  timestamp: string;
  requestId?: string;
  userId?: string;
  workspaceId?: string;
  context?: Record<string, unknown>;
  error?: {
    name?: string;
    message?: string;
    code?: string;
  };
}

const REDACTED_KEYS = new Set([
  "password",
  "token",
  "accesstoken",
  "refreshtoken",
  "secret",
  "apikey",
  "groqkey",
  "authorization",
  "cookie",
  "credential",
  "pepper",
]);

function redactSensitiveData(data: unknown): unknown {
  if (!data || typeof data !== "object") {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map(redactSensitiveData);
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    const lowerKey = key.toLowerCase();
    if (REDACTED_KEYS.has(lowerKey) || lowerKey.includes("secret") || lowerKey.includes("token") || lowerKey.includes("key")) {
      sanitized[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      sanitized[key] = redactSensitiveData(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

/** Receives warnings and errors after redaction (e.g. to persist them for the admin log view). */
export type LogSink = (payload: LogPayload & { level: "warn" | "error" }) => void;

export type { LogPayload };

class Logger {
  private sink: LogSink | null = null;

  /** Installs the sink for warnings and errors. A failing sink never affects the caller. */
  setSink(sink: LogSink | null): void {
    this.sink = sink;
  }

  private forward(payload: LogPayload): void {
    if (!this.sink || (payload.level !== "warn" && payload.level !== "error")) return;
    try {
      this.sink(payload as LogPayload & { level: "warn" | "error" });
    } catch {
      // Logging must never throw.
    }
  }

  private format(level: LogLevel, message: string, context?: Record<string, unknown>, error?: unknown): LogPayload {
    const sanitizedContext = context ? (redactSensitiveData(context) as Record<string, unknown>) : undefined;
    
    let errorObj: LogPayload["error"] | undefined;
    if (error instanceof Error) {
      errorObj = {
        name: error.name,
        message: error.message,
        code: (error as unknown as { code?: string }).code,
      };
    } else if (typeof error === "string") {
      errorObj = { message: error };
    }

    return {
      level,
      message,
      timestamp: new Date().toISOString(),
      ...(sanitizedContext?.requestId ? { requestId: String(sanitizedContext.requestId) } : {}),
      ...(sanitizedContext?.userId ? { userId: String(sanitizedContext.userId) } : {}),
      ...(sanitizedContext?.workspaceId ? { workspaceId: String(sanitizedContext.workspaceId) } : {}),
      context: sanitizedContext,
      error: errorObj,
    };
  }

  info(message: string, context?: Record<string, unknown>): void {
    const payload = this.format("info", message, context);
    console.log(JSON.stringify(payload));
  }

  warn(message: string, context?: Record<string, unknown>, error?: unknown): void {
    const payload = this.format("warn", message, context, error);
    console.warn(JSON.stringify(payload));
    this.forward(payload);
  }

  error(message: string, context?: Record<string, unknown>, error?: unknown): void {
    const payload = this.format("error", message, context, error);
    console.error(JSON.stringify(payload));
    this.forward(payload);
  }

  debug(message: string, context?: Record<string, unknown>): void {
    if (process.env.NODE_ENV === "development") {
      const payload = this.format("debug", message, context);
      console.debug(JSON.stringify(payload));
    }
  }
}

export const logger = new Logger();

