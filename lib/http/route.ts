import "server-only";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { formatErrorResponse } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { validateOrigin } from "@/lib/security/csrf";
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

const NO_STORE = "no-store";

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

/** Unauthenticated endpoint (login, register, refresh). CSRF origin checks still apply to mutations. */
export function publicRoute<P extends Params = Params>(handler: (ctx: BaseContext<P>) => Promise<HandlerResult>) {
  return async (req: NextRequest, context: { params: P }): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      validateOrigin(req);
      await connectToDatabase();
      return finalize(await handler({ req, params: context?.params ?? ({} as P), requestId }));
    } catch (err) {
      return handleError(err, requestId, req);
    }
  };
}

/** Authenticated endpoint. Every request re-validates session, user status and workspace membership. */
export function authedRoute<P extends Params = Params>(
  handler: (ctx: AuthedContext<P>) => Promise<HandlerResult>,
  options: { access?: Access } = {}
) {
  const access = options.access ?? "read";
  return async (req: NextRequest, context: { params: P }): Promise<Response> => {
    const requestId = crypto.randomUUID();
    try {
      validateOrigin(req);
      const auth = await authenticateRequest(req);
      if (access === "write") requireWorkspaceMember(auth);
      if (access === "admin") requireWorkspaceAdmin(auth);
      if (access === "superadmin") requireSuperAdmin(auth);
      return finalize(await handler({ req, params: context?.params ?? ({} as P), requestId, auth }));
    } catch (err) {
      return handleError(err, requestId, req);
    }
  };
}

/** Reads a JSON body; an empty body is treated as `{}`. */
export async function readJson(req: NextRequest): Promise<unknown> {
  const text = await req.text();
  if (!text.trim()) return {};
  return JSON.parse(text);
}
