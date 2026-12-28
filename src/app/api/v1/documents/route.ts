import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, searchParamsToObject, toObjectId } from "@/lib/validation";
import { documentService } from "@/modules/documents/document.service";
import { createDocumentSchema, listDocumentsSchema } from "@/modules/documents/document.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ req, auth }) => {
  const q = parseWith(listDocumentsSchema, searchParamsToObject(req.nextUrl.searchParams));
  const result = await documentService.listDocuments(auth.workspaceObjectId, {
    ...q,
    projectId: q.projectId ? toObjectId(q.projectId) : undefined,
  });
  return NextResponse.json({
    success: true,
    data: result.documents,
    pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
  });
});

export const POST = authedRoute(
  async ({ req, auth }) => {
    const input = parseWith(createDocumentSchema, await readJson(req));
    const doc = await documentService.createDocument(auth.workspaceObjectId, auth.userObjectId, {
      ...input,
      projectId: toObjectId(input.projectId),
    });
    return NextResponse.json({ success: true, data: doc }, { status: 201 });
  },
  { access: "write" }
);
