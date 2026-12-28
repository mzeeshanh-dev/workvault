import { NextResponse } from "next/server";
import { authService } from "@/modules/auth/auth.service";
import { publicRoute } from "@/lib/http/route";
import { COOKIE_NAMES, verifyAccessToken } from "@/lib/security/tokens";
import { clearAuthCookies } from "@/lib/security/auth-cookies";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = publicRoute(async ({ req }) => {
  const accessToken = req.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;
  const refreshToken = req.cookies.get(COOKIE_NAMES.REFRESH_TOKEN)?.value;

  let sessionId: string | undefined;
  if (accessToken) {
    try {
      sessionId = (await verifyAccessToken(accessToken)).sessionId;
    } catch {
      // Expired access token: the refresh cookie still identifies the session.
    }
  }

  await authService.logout({ sessionId, refreshToken });

  const response = NextResponse.json({ success: true, data: { loggedOut: true } });
  clearAuthCookies(response);
  return response;
});
