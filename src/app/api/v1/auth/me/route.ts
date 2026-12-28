import { z } from "zod";
import { User } from "@/infrastructure/database/models/User";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { isValidTimeZone } from "@/lib/time/timezone";
import { workspaceService } from "@/modules/workspaces/workspace.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ auth }) => {
  const [user, workspaces] = await Promise.all([
    User.findById(auth.userObjectId).select("name email systemRole timezone").lean(),
    workspaceService.listForUser(auth.userObjectId),
  ]);

  return {
    user: {
      id: auth.userId,
      name: user?.name ?? auth.name,
      email: user?.email ?? auth.email,
      systemRole: auth.systemRole,
      timezone: user?.timezone || "UTC",
      activeWorkspaceId: auth.activeWorkspaceId,
    },
    workspace: workspaces.find((w) => w.id === auth.activeWorkspaceId) ?? null,
    workspaces,
  };
});

const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    /** IANA zone used for work dates, "today" and report boundaries. Existing entries keep their own zone. */
    timezone: z.string().max(64).refine(isValidTimeZone, "Unknown time zone").optional(),
  })
  .refine((v) => v.name !== undefined || v.timezone !== undefined, { message: "Nothing to update" });

export const PATCH = authedRoute(async ({ req, auth }) => {
  const input = parseWith(profileSchema, await readJson(req));
  const user = await User.findByIdAndUpdate(auth.userObjectId, { $set: input }, { returnDocument: "after", runValidators: true }).select("name timezone").lean();
  return { name: user?.name, timezone: user?.timezone };
});
