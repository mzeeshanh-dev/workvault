import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { updateEntrySchema } from "@/modules/progress/progress-entry.schemas";
import { progressEntryService } from "@/modules/progress/progress-entry.service";
import { progressEnrichmentService } from "@/modules/progress/progress-enrichment.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) =>
  progressEntryService.getView(scopeFrom(auth), toObjectId(params.id, "entry identifier"))
);

/** Edits keep the previous text as a version; changed text is re-enriched. 409 on a stale revision. */
export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) => {
    const scope = scopeFrom(auth);
    const input = parseWith(updateEntrySchema, await readJson(req));
    const entryId = toObjectId(params.id, "entry identifier");
    const { textChanged } = await progressEntryService.update(scope, entryId, input);
    if (textChanged) await progressEnrichmentService.enrich(scope.userId, scope.workspaceId, entryId);
    return progressEntryService.getView(scope, entryId);
  },
  { access: "write" }
);

export const DELETE = authedRoute<P>(
  async ({ auth, params }) => progressEntryService.delete(scopeFrom(auth), toObjectId(params.id, "entry identifier")),
  { access: "write" }
);
