import { NextRequest } from "next/server";
import { ForbiddenError } from "@/lib/errors";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function allowedHosts(req: NextRequest): Set<string> {
  const hosts = new Set<string>();
  const host = req.headers.get("host");
  if (host) hosts.add(host);
  const forwardedHost = req.headers.get("x-forwarded-host");
  if (forwardedHost) hosts.add(forwardedHost.split(",")[0].trim());
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try {
      hosts.add(new URL(appUrl).host);
    } catch {
      // ignore malformed configuration; host header still applies
    }
  }
  return hosts;
}

function assertSameHost(value: string, hosts: Set<string>, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ForbiddenError(`Invalid ${label} header`, "CSRF_REJECTED");
  }
  if (!hosts.has(parsed.host)) {
    throw new ForbiddenError(`CSRF violation: ${label} mismatch`, "CSRF_REJECTED");
  }
}

/**
 * Defends cookie-authenticated, state-changing requests against CSRF.
 *
 * SameSite=Lax cookies already block most cross-site POSTs; this adds an explicit check of
 * `Sec-Fetch-Site`, `Origin` and `Referer` against the application host(s).
 */
export function validateOrigin(req: NextRequest): void {
  if (SAFE_METHODS.has(req.method)) {
    return;
  }

  if (req.headers.get("sec-fetch-site") === "cross-site") {
    throw new ForbiddenError("CSRF violation: cross-site request", "CSRF_REJECTED");
  }

  const hosts = allowedHosts(req);
  if (hosts.size === 0) {
    throw new ForbiddenError("Missing Host header", "CSRF_REJECTED");
  }

  const origin = req.headers.get("origin");
  if (origin && origin !== "null") {
    assertSameHost(origin, hosts, "Origin");
    return;
  }

  const referer = req.headers.get("referer");
  if (referer) {
    assertSameHost(referer, hosts, "Referer");
    return;
  }

  // Non-browser clients (no Origin/Referer) are only allowed when they do not carry auth cookies,
  // i.e. when they authenticate with an explicit Bearer token or are unauthenticated.
  const hasAuthCookies = req.cookies.has("wv_access_token") || req.cookies.has("wv_refresh_token");
  if (hasAuthCookies) {
    throw new ForbiddenError("Missing Origin/Referer headers for cookie-authenticated mutation", "CSRF_REJECTED");
  }
}
