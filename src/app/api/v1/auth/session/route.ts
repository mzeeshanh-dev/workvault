import { NextRequest, NextResponse } from "next/server";
import { COOKIE_NAMES } from "@/lib/security/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `GET /api/v1/auth/session` — says only whether the browser holds a session cookie
 * (access or refresh). It verifies nothing and returns no identity, so it is safe to call
 * without a session. Public pages use it to skip `/auth/me` (and its 401) for visitors who were
 * never signed in; anything that needs the user still goes through `/auth/me`.
 */
export function GET(req: NextRequest) {
  const present = !!(req.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || req.cookies.get(COOKIE_NAMES.REFRESH_TOKEN)?.value);
  return NextResponse.json({ data: { present } }, { headers: { "Cache-Control": "no-store" } });
}
