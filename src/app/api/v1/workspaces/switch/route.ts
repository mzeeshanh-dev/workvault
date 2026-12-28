import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { workspaceService } from "@/modules/workspaces/workspace.service";
import { signAccessToken, COOKIE_NAMES, getCookieOptions } from "@/lib/security/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const switchSchema = z.object({ workspaceId: objectIdSchema });

export const POST = authedRoute(async ({ req, auth }) => {
  const { workspaceId } = parseWith(switchSchema, await readJson(req));
  const workspace = await workspaceService.switchActive(auth.userObjectId, toObjectId(workspaceId));

  // Re-issue the access token so its claims match the new workspace immediately.
  const accessToken = await signAccessToken({
    userId: auth.userId,
    sessionId: auth.sessionId,
    role: workspace.role,
    email: auth.email,
    activeWorkspaceId: workspace.id,
  });

  const response = NextResponse.json({ success: true, data: { workspace } });
  response.cookies.set(COOKIE_NAMES.ACCESS_TOKEN, accessToken, getCookieOptions("access"));
  return response;
});
