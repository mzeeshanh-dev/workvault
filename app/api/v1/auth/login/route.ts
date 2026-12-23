import { NextResponse } from "next/server";
import { authService } from "@/modules/auth/auth.service";
import { loginSchema } from "@/modules/auth/auth.schemas";
import { publicRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { setAuthCookies } from "@/lib/security/auth-cookies";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = publicRoute(async ({ req }) => {
  const ip = getClientIp(req.headers);
  checkRateLimit(ip, { windowMs: 60_000, max: 15, keyPrefix: "login" });

  const input = parseWith(loginSchema, await readJson(req));
  const result = await authService.login({
    ...input,
    userAgent: req.headers.get("user-agent") || undefined,
    ipAddress: ip,
  });

  const response = NextResponse.json({ success: true, data: { user: result.user, workspace: result.workspace } });
  setAuthCookies(response, result);
  return response;
});
