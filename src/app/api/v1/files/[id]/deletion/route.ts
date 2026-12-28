import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { fileDeletionService } from "@/modules/files/file-deletion.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Retries an unfinished deletion from its recorded state. */
export const POST = authedRoute<{ id: string }>(
  async ({ auth, params }) => fileDeletionService.retry(scopeFrom(auth), toObjectId(params.id, "file identifier")),
  { access: "write" }
);
