import { authService } from "@/modules/auth/auth.service";
import { authedRoute } from "@/lib/http/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ auth }) => authService.listSessions(auth.userObjectId, auth.sessionId));

/** Signs out every other device. */
export const DELETE = authedRoute(async ({ auth }) => ({
  revoked: await authService.revokeOtherSessions(auth.userObjectId, auth.sessionId),
}));
