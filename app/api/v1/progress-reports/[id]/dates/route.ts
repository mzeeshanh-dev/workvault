import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { progressService } from "@/modules/progress/progress.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dates that have entries — the only dates the export calendar enables. */
export const GET = authedRoute<{ id: string }>(async ({ auth, params }) =>
  progressService.entryDates(auth.workspaceObjectId, toObjectId(params.id, "report identifier"))
);
