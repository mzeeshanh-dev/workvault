import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { createEntrySchema, listEntriesSchema } from "@/modules/progress/progress-entry.schemas";
import { progressEntryService } from "@/modules/progress/progress-entry.service";
import { progressEnrichmentService } from "@/modules/progress/progress-enrichment.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Timeline of progress entries in the active workspace (filters: project, date range, text, tag). */
export const GET = authedRoute(async ({ req, auth }) => {
  const input = parseWith(listEntriesSchema, searchParamsToObject(req.nextUrl.searchParams));
  const result = await progressEntryService.list(scopeFrom(auth), input);
  return NextResponse.json({ success: true, ...result });
});

/**
 * Saves a daily note (or merges it into the author's entry for the same project, module and
 * day — see `sameDay`), then enriches it with AI in the same request. The note is persisted
 * before the AI call, so an AI failure returns the saved entry with `enrichment.status: failed`.
 */
export const POST = authedRoute(
  async ({ req, auth }) => {
    const scope = scopeFrom(auth);
    const input = parseWith(createEntrySchema, await readJson(req));
    const { entry, replayed, sameDay, textChanged } = await progressEntryService.create(scope, input);
    // A merged note is re-structured as a whole, so the insights cover the old and new details.
    if (!replayed && textChanged && input.enrich) {
      await progressEnrichmentService.enrich(scope.userId, scope.workspaceId, entry._id, { force: !!sameDay });
    }
    const view = await progressEntryService.getView(scope, entry._id);
    const created = !replayed && !sameDay;
    return NextResponse.json({ success: true, data: { entry: view, replayed, sameDay: sameDay ?? null } }, { status: created ? 201 : 200 });
  },
  { access: "write", rateLimit: RATE_LIMITS.ai }
);
