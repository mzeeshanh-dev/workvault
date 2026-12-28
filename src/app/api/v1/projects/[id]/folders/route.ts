import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { verifyProjectAccess } from "@/lib/security/auth-context";
import { scopeFrom } from "@/lib/security/access-scope";
import { fileService } from "@/modules/files/file.service";
import { createFolderSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ auth, params }) => {
  const project = await verifyProjectAccess(auth, params.id);
  return fileService.listFolders(scopeFrom(auth), project._id);
});

export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const project = await verifyProjectAccess(auth, params.id);
    const { name } = parseWith(createFolderSchema, await readJson(req));
    return NextResponse.json({ success: true, data: await fileService.createFolder(scopeFrom(auth), project._id, name) }, { status: 201 });
  },
  { access: "write" }
);
