import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { adminService } from "@/modules/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `DELETE /api/v1/admin/users/:id/sessions` — signs the user out on every device. */
export const DELETE = authedRoute<{ id: string }>(
  async ({ auth, params }) => adminService.revokeSessions(auth.userObjectId, toObjectId(params.id, "user identifier")),
  { access: "superadmin" }
);
