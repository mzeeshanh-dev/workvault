import { publicRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { COOKIE_NAMES, verifyAccessToken } from "@/lib/security/tokens";
import { pageViewSchema, pageViewService } from "@/modules/telemetry/page-view.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `POST /api/v1/telemetry/page-view` — records one app page view for the Super Admin traffic
 * view. Anonymous visits are counted too; a signed-in visitor's id comes only from their
 * verified access token, never from the body.
 */
export const POST = publicRoute(
  async ({ req }) => {
    const input = parseWith(pageViewSchema, await readJson(req, 4096));
    let userId: string | null = null;
    const token = req.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;
    if (token) {
      try {
        userId = (await verifyAccessToken(token)).userId ?? null;
      } catch {
        // Expired or invalid token: count the view anonymously.
      }
    }
    const recorded = await pageViewService.record(input, {
      userAgent: req.headers.get("user-agent") ?? "",
      host: req.headers.get("host"),
      country: req.headers.get("x-vercel-ip-country"),
      userId,
    });
    return { recorded };
  },
  { rateLimit: RATE_LIMITS.telemetry }
);
