import { NextResponse } from "next/server";
import { authService } from "@/modules/auth/auth.service";
import { publicRoute } from "@/lib/http/route";
import { COOKIE_NAMES } from "@/lib/security/tokens";
import { setAuthCookies, clearAuthCookies } from "@/lib/security/auth-cookies";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { AppError, formatErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Rotates the HttpOnly refresh cookie. The token is only ever read from the cookie, never from the body. */
export const POST = publicRoute(async ({ req, requestId }) => {
  const ip = getClientIp(req.headers);
  checkRateLimit(ip, { windowMs: 60_000, max: 60, keyPrefix: "refresh" });

  const rawRefreshToken = req.cookies.get(COOKIE_NAMES.REFRESH_TOKEN)?.value ?? "";

  try {
    const tokens = await authService.rotateRefreshToken(rawRefreshToken, {
      ipAddress: ip,
      userAgent: req.headers.get("user-agent") || undefined,
    });
    const response = NextResponse.json({ success: true, data: { refreshed: true } });
    setAuthCookies(response, tokens);
    return response;
  } catch (err) {
    // Any refresh failure ends the browser session: clear cookies so the client stops retrying.
    const response = formatErrorResponse(err, requestId);
    if (err instanceof AppError && (err.statusCode === 401 || err.statusCode === 403)) {
      clearAuthCookies(response);
    }
    return response;
  }
});
