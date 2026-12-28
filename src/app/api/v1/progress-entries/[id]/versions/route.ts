import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { progressEntryService } from "@/modules/progress/progress-entry.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Earlier revisions of an entry's text (newest first). */
export const GET = authedRoute<{ id: string }>(async ({ auth, params }) =>
  progressEntryService.versions(scopeFrom(auth), toObjectId(params.id, "entry identifier"))
);
