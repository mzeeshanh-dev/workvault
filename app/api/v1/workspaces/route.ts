import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { workspaceService } from "@/modules/workspaces/workspace.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createSchema = z.object({ name: z.string().trim().min(1, "Workspace name is required").max(80) });

export const GET = authedRoute(async ({ auth }) => workspaceService.listForUser(auth.userObjectId));

export const POST = authedRoute(async ({ req, auth }) => {
  const { name } = parseWith(createSchema, await readJson(req));
  return NextResponse.json({ success: true, data: await workspaceService.create(auth.userObjectId, name) }, { status: 201 });
});
