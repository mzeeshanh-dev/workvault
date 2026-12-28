import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { adminAssistantService, adminAskSchema } from "@/modules/admin/admin-assistant.service";
import { adminTimeZone } from "@/modules/admin/admin-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** `POST /api/v1/admin/assistant` — the Super Admin's AI assistant over read-only platform analytics. */
export const POST = authedRoute(
  async ({ req, auth }) => adminAssistantService.ask(auth.userObjectId, await adminTimeZone(auth), parseWith(adminAskSchema, await readJson(req))),
  { access: "superadmin", rateLimit: RATE_LIMITS.adminAssistant }
);
