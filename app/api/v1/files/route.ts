import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject, toObjectId } from "@/lib/validation";
import { fileService } from "@/modules/files/file.service";
import { listFilesSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Files across the active workspace (the Vault), optionally filtered by project/folder. */
export const GET = authedRoute(async ({ req, auth }) => {
  const q = parseWith(listFilesSchema, searchParamsToObject(req.nextUrl.searchParams));
  const result = await fileService.listFiles(auth.workspaceObjectId, {
    ...q,
    projectId: q.projectId ? toObjectId(q.projectId) : undefined,
    folderId: q.folderId === "root" ? "root" : q.folderId ? toObjectId(q.folderId) : undefined,
  });
  return NextResponse.json({
    success: true,
    data: result.files,
    pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
  });
});
