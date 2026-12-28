import { NextResponse } from "next/server";

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;
  public readonly details?: unknown;

  constructor(message: string, statusCode: number = 500, code: string = "INTERNAL_SERVER_ERROR", details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string = "Authentication required", code: string = "UNAUTHORIZED") {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = "Access denied", code: string = "FORBIDDEN") {
    super(message, 403, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = "Resource not found", code: string = "NOT_FOUND") {
    super(message, 404, code);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(message: string = "Payload too large", code: string = "PAYLOAD_TOO_LARGE") {
    super(message, 413, code);
  }
}

export class ConflictError extends AppError {
  constructor(message: string = "Resource conflict", code: string = "CONFLICT", details?: unknown) {
    super(message, 409, code, details);
  }
}

export class ValidationError extends AppError {
  constructor(message: string = "Validation failed", details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", details);
  }
}

export class RateLimitError extends AppError {
  public readonly retryAfterSeconds?: number;

  constructor(message: string = "Rate limit exceeded", details?: { retryAfter?: number } & Record<string, unknown>, code = "RATE_LIMIT_EXCEEDED") {
    super(message, 429, code, details);
    this.retryAfterSeconds = details?.retryAfter;
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message: string = "Service unavailable", code: string = "SERVICE_UNAVAILABLE", details?: unknown) {
    super(message, 503, code, details);
  }
}

export function formatErrorResponse(err: unknown, requestId: string): NextResponse<ApiErrorResponse> {
  const headers: Record<string, string> = { "Cache-Control": "no-store" };

  if (err instanceof RateLimitError && err.retryAfterSeconds) {
    headers["Retry-After"] = String(Math.max(1, Math.ceil(err.retryAfterSeconds)));
  }

  if (err instanceof AppError) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: err.code,
          message: err.message,
          requestId,
          ...(err.details ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode, headers }
    );
  }

  // Malformed JSON request bodies
  if (err instanceof SyntaxError) {
    return NextResponse.json(
      { success: false, error: { code: "INVALID_JSON", message: "Request body must be valid JSON", requestId } },
      { status: 400, headers }
    );
  }

  // Generic fallback without leaking stack traces or internal secrets
  const message = err instanceof Error ? err.message : "An unexpected error occurred";
  return NextResponse.json(
    {
      success: false,
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: process.env.NODE_ENV === "development" ? message : "An unexpected error occurred",
        requestId,
      },
    },
    { status: 500, headers }
  );
}

