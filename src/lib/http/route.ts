import "server-only";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { formatErrorResponse, PayloadTooLargeError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { validateOrigin } from "@/lib/security/csrf";
import { RateLimitPolicy, getClientIp, rateLimiter } from "@/lib/security/rate-limit";
import {
  AuthContext,
  authenticateRequest,
  requireSuperAdmin,
  requireWorkspaceAdmin,
  requireWorkspaceMember,
} from "@/lib/security/auth-context";
import { connectToDatabase } from "@/infrastructure/database/mongodb";

type Params = Record<string, string>;

interface BaseContext<P extends Params> {
  req: NextRequest;
  params: P;
  requestId: string;
}

export interface AuthedContext<P extends Params> extends BaseContext<P> {
  auth: AuthContext;
}

/**
 * - `read`: any workspace member (including VIEWER)
 * - `write`: OWNER / ADMIN / MEMBER
 * - `admin`: OWNER / ADMIN
 * - `superadmin`: platform administration only
 */
export type Access = "read" | "write" | "admin" | "superadmin";

type HandlerResult = Response | object | null | undefined | void;

/** Next.js 15 passes dynamic route params as a Promise. */
type RouteContext<P extends Params> = { params: Promise<P> };

interface RouteOptions {
  /** Durable rate limit; keyed by user for authenticated routes and by client IP for public ones. */
  rateLimit?: RateLimitPolicy;
}

const NO_STORE = "no-store";
/** Largest JSON body accepted by `readJson` (bounded before parsing/validation). */
export const MAX_JSON_BODY_BYTES = 256 * 1024;

function finalize(result: HandlerResult): Response {
  const response = result instanceof Response ? result : NextResponse.json({ success: true, data: result ?? null });
  // Private, per-user data must never be stored by shared caches or the browser cache.
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", NO_STORE);
  }
  return response;
}

function handleError(err: unknown, requestId: string, req: NextRequest): Response {
  const status = err && typeof err === "object" && "statusCode" in err ? Number((err as { statusCode: number }).statusCode) : 500;
  if (status >= 500) {
    logger.error("API request failed", { requestId, method: req.method, path: req.nextUrl.pathname }, err);
  }
  return formatErrorResponse(err, requestId);
}

async function resolveParams<P extends Params>(context: RouteContext<P> | undefined): Promise<P> {
  return ((await context?.params) ?? {}) as P;
}

/** Unauthenticated endpoint (login, register, refresh). CSRF origin checks still apply to mutations. */
export function publicRoute<P extends Params = Params>(handler: (ctx: BaseContext<P>) => Promise<HandlerResult>, options: RouteOptions = {}) {
  return async (req: NextRequest, context: RouteContext<P>): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      validateOrigin(req);
      await connectToDatabase();
      if (options.rateLimit) await rateLimiter.consume(getClientIp(req.headers), options.rateLimit);
      return finalize(await handler({ req, params: await resolveParams(context), requestId }));
    } catch (err) {
      return handleError(err, requestId, req);
    }
  };
}

/** Authenticated endpoint. Every request re-validates session, user status and workspace membership. */
export function authedRoute<P extends Params = Params>(
  handler: (ctx: AuthedContext<P>) => Promise<HandlerResult>,
  options: RouteOptions & { access?: Access } = {}
) {
  const access = options.access ?? "read";
  return async (req: NextRequest, context: RouteContext<P>): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      validateOrigin(req);
      const auth = await authenticateRequest(req);
      if (access === "write") requireWorkspaceMember(auth);
      if (access === "admin") requireWorkspaceAdmin(auth);
      if (access === "superadmin") requireSuperAdmin(auth);
      if (options.rateLimit) await rateLimiter.consume(auth.userId, options.rateLimit);
      return finalize(await handler({ req, params: await resolveParams(context), requestId, auth }));
    } catch (err) {
      return handleError(err, requestId, req);
    }
  };
}

/** Reads a JSON body (at most MAX_JSON_BODY_BYTES); an empty body is treated as `{}`. */
export async function readJson(req: NextRequest, maxBytes = MAX_JSON_BODY_BYTES): Promise<unknown> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new PayloadTooLargeError("Request body is too large", "BODY_TOO_LARGE");
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw new PayloadTooLargeError("Request body is too large", "BODY_TOO_LARGE");
  if (!text.trim()) return {};
  return JSON.parse(text);
}

/** A binary download that is never cached. */
export function fileResponse(body: Buffer | Uint8Array | string, contentType: string, disposition: string): Response {
  return new Response(typeof body === "string" ? body : new Uint8Array(body), {
    headers: { "Content-Type": contentType, "Content-Disposition": disposition, "Cache-Control": NO_STORE },
  });
}
