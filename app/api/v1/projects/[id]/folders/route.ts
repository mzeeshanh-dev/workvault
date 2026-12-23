import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { verifyProjectAccess } from "@/lib/security/auth-context";
import { fileService } from "@/modules/files/file.service";
import { actorFrom, createFolderSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ auth, params }) => {
  const project = await verifyProjectAccess(auth, params.id);
  return fileService.listFolders(auth.workspaceObjectId, project._id);
});

export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const project = await verifyProjectAccess(auth, params.id);
    const { name } = parseWith(createFolderSchema, await readJson(req));
    return NextResponse.json({ success: true, data: await fileService.createFolder(actorFrom(auth), project._id, name) }, { status: 201 });
  },
  { access: "write" }
);
