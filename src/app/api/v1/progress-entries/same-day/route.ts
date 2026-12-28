import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { sameDayLookupSchema } from "@/modules/progress/progress-entry.schemas";
import { progressEntryService } from "@/modules/progress/progress-entry.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * `GET /api/v1/progress-entries/same-day?projectId=&workDate=&moduleName=` — the caller's own
 * entry for that project, module and day (or null). A new note for that day merges into it.
 */
export const GET = authedRoute(async ({ req, auth }) =>
  progressEntryService.sameDay(scopeFrom(auth), parseWith(sameDayLookupSchema, searchParamsToObject(req.nextUrl.searchParams)))
);
