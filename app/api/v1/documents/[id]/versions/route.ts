import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { documentService } from "@/modules/documents/document.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ auth, params }) =>
  documentService.listVersions(auth.workspaceObjectId, toObjectId(params.id, "document identifier"))
);
