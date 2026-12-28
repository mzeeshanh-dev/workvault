import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { templateInputSchema, templateService } from "@/modules/templates/template.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Built-in templates plus the workspace's custom/uploaded templates. */
export const GET = authedRoute(async ({ req, auth }) => {
  const category = req.nextUrl.searchParams.get("category") ?? undefined;
  return templateService.list(auth.workspaceObjectId, category === "documentation" || category === "stakeholders" ? category : undefined);
});

export const POST = authedRoute(
  async ({ req, auth }) => {
    const input = parseWith(templateInputSchema, await readJson(req));
    return NextResponse.json({ success: true, data: await templateService.create(auth.workspaceObjectId, auth.userObjectId, input) }, { status: 201 });
  },
  { access: "write" }
);
