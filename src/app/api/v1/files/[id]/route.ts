import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { fileService } from "@/modules/files/file.service";
import { fileDeletionService } from "@/modules/files/file-deletion.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) => fileService.getFile(scopeFrom(auth), toObjectId(params.id, "file identifier")));

/**
 * Deletes the Cloudinary asset and every record extracted from the file. The response says
 * whether the lifecycle finished (`completed`) or is pending a retry (`state`, `error`).
 */
export const DELETE = authedRoute<P>(
  async ({ auth, params }) => fileDeletionService.requestDeletion(scopeFrom(auth), toObjectId(params.id, "file identifier")),
  { access: "write" }
);
