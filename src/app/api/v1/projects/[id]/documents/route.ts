import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { verifyProjectAccess } from "@/lib/security/auth-context";
import { documentService } from "@/modules/documents/document.service";
import { listDocumentsSchema } from "@/modules/documents/document.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ req, auth, params }) => {
  const project = await verifyProjectAccess(auth, params.id);
  const q = parseWith(listDocumentsSchema, searchParamsToObject(req.nextUrl.searchParams));

  const result = await documentService.listDocuments(auth.workspaceObjectId, { ...q, projectId: project._id });

  return NextResponse.json({
    success: true,
    data: result.documents,
    pagination: { total: result.total, page: result.page, limit: result.limit, totalPages: result.totalPages },
  });
});
