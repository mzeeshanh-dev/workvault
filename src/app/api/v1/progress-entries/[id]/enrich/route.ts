import { authedRoute, readJson } from "@/lib/http/route";
import { z } from "zod";
import { parseWith, toObjectId } from "@/lib/validation";
import { scopeFrom, assertCanModify } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { progressEntryService } from "@/modules/progress/progress-entry.service";
import { progressEnrichmentService } from "@/modules/progress/progress-enrichment.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ force: z.boolean().default(false) });

/** Retries AI enrichment (after a failure), or regenerates it with `force: true`. */
export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const scope = scopeFrom(auth);
    const { force } = parseWith(schema, await readJson(req));
    const entryId = toObjectId(params.id, "entry identifier");
    const entry = await progressEntryService.get(scope, entryId);
    assertCanModify(scope, entry.createdBy, "this entry");
    const outcome = await progressEnrichmentService.enrich(scope.userId, scope.workspaceId, entryId, { force });
    return { outcome, entry: await progressEntryService.getView(scope, entryId) };
  },
  { access: "write", rateLimit: RATE_LIMITS.ai }
);
