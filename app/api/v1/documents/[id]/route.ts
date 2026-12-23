import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { documentService } from "@/modules/documents/document.service";
import { updateDocumentSchema } from "@/modules/documents/document.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) =>
  documentService.getDocument(auth.workspaceObjectId, toObjectId(params.id, "document identifier"))
);

export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) => {
    const input = parseWith(updateDocumentSchema, await readJson(req));
    const updated = await documentService.updateDocument(
      auth.workspaceObjectId,
      toObjectId(params.id, "document identifier"),
      auth.userObjectId,
      input
    );
    // Only metadata is returned: the editor already holds the content it sent.
    return {
      _id: updated._id,
      title: updated.title,
      type: updated.type,
      status: updated.status,
      revision: updated.revision,
      wordCount: updated.wordCount,
      versionCount: updated.versionCount,
      updatedAt: updated.updatedAt,
    };
  },
  { access: "write" }
);

/** Archives (soft-deletes) the document. */
export const DELETE = authedRoute<P>(
  async ({ auth, params }) =>
    documentService.archiveDocument(auth.workspaceObjectId, toObjectId(params.id, "document identifier"), auth.userObjectId),
  { access: "write" }
);
