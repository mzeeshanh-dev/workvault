import { authService } from "@/modules/auth/auth.service";
import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = authedRoute<{ id: string }>(async ({ auth, params }) => {
  await authService.revokeSession(auth.userObjectId, toObjectId(params.id, "session identifier"));
  return { revoked: true };
});
