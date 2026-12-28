import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { scopeFrom, assertCanModify } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { NotFoundError } from "@/lib/errors";
import { File } from "@/infrastructure/database/models/File";
import { fileService } from "@/modules/files/file.service";
import { ingestionService } from "@/modules/ingestion/ingestion.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ retry: z.boolean().default(false) });

/**
 * Extracts text and knowledge from an uploaded file. Called by the browser right after an
 * upload is finalized; `retry: true` re-queues a failed/duplicate/no-text file first.
 * Unfinished work is also picked up by the maintenance cron.
 */
export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const scope = scopeFrom(auth);
    const fileId = toObjectId(params.id, "file identifier");
    const { retry } = parseWith(schema, await readJson(req));
    const file = await File.findOne({ _id: fileId, workspaceId: scope.workspaceId, lifecycle: "active" }).select("ownerId").lean();
    if (!file) throw new NotFoundError("File not found", "FILE_NOT_FOUND");
    if (retry) {
      assertCanModify(scope, file.ownerId, "this file");
      await fileService.requeue(scope, fileId);
    }
    const outcome = await ingestionService.process(fileId, scope.workspaceId);
    return { outcome, file: await fileService.getFile(scope, fileId) };
  },
  { access: "write", rateLimit: RATE_LIMITS.upload }
);
