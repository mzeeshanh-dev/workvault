import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { ValidationError } from "@/lib/errors";
import { documentService } from "@/modules/documents/document.service";
import { parseVersionNumber } from "@/modules/documents/document.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string; version: string }>(async ({ auth, params }) => {
  const versionNumber = parseVersionNumber(params.version);
  if (Number.isNaN(versionNumber)) throw new ValidationError("Invalid version number");
  return documentService.getVersion(auth.workspaceObjectId, toObjectId(params.id, "document identifier"), versionNumber);
});
