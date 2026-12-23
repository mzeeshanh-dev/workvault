import { User } from "@/infrastructure/database/models/User";
import { authedRoute } from "@/lib/http/route";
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
