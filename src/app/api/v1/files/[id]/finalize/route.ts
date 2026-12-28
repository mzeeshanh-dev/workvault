import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { fileService } from "@/modules/files/file.service";
import { finalizeSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Step 2 of an upload: verify the Cloudinary response and mark the file ready for processing. */
export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const input = parseWith(finalizeSchema, await readJson(req));
    return fileService.finalizeUpload(scopeFrom(auth), toObjectId(params.id, "file identifier"), input);
  },
  { access: "write" }
);
