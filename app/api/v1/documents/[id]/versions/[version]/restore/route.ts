import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { ValidationError } from "@/lib/errors";
import { documentService } from "@/modules/documents/document.service";
import { parseVersionNumber, restoreVersionSchema } from "@/modules/documents/document.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = authedRoute<{ id: string; version: string }>(
  async ({ req, auth, params }) => {
    const versionNumber = parseVersionNumber(params.version);
    if (Number.isNaN(versionNumber)) throw new ValidationError("Invalid version number");
    const { expectedRevision } = parseWith(restoreVersionSchema, await readJson(req));
    return documentService.restoreVersion(
      auth.workspaceObjectId,
      toObjectId(params.id, "document identifier"),
      auth.userObjectId,
      versionNumber,
      expectedRevision
    );
  },
  { access: "write" }
);
