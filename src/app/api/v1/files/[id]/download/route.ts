import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { fileService } from "@/modules/files/file.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns a signed Cloudinary URL that expires after five minutes. */
export const GET = authedRoute<{ id: string }>(async ({ auth, params }) =>
  fileService.getDownloadUrl(scopeFrom(auth), toObjectId(params.id, "file identifier"))
);
