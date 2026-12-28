import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { adminService } from "@/modules/admin/admin.service";
import { adminAnalyticsService } from "@/modules/admin/admin-analytics.service";
import { adminTimeZone } from "@/modules/admin/admin-context";
import { updateUserSchema } from "@/modules/admin/admin.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

/** One account in detail: workspaces, counts, AI usage, sessions, recent activity (metadata only). */
export const GET = authedRoute<P>(
  async ({ auth, params }) => adminAnalyticsService.userDetail(toObjectId(params.id, "user identifier"), await adminTimeZone(auth)),
  { access: "superadmin" }
);

/** Suspend / reactivate (`status`) or grant / remove Super Admin (`systemRole`). */
export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) => {
    const input = parseWith(updateUserSchema, await readJson(req));
    const targetId = toObjectId(params.id, "user identifier");
    const result: Record<string, unknown> = { id: targetId.toString() };
    if (input.status) Object.assign(result, await adminService.setUserStatus(auth.userObjectId, targetId, input.status));
    if (input.systemRole) Object.assign(result, await adminService.setUserRole(auth.userObjectId, targetId, input.systemRole));
    return result;
  },
  { access: "superadmin" }
);
