import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { adminService } from "@/modules/admin/admin.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ status: z.enum(["active", "suspended"]) });

export const PATCH = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const { status } = parseWith(schema, await readJson(req));
    return adminService.setUserStatus(auth.userObjectId, toObjectId(params.id, "user identifier"), status);
  },
  { access: "superadmin" }
);
