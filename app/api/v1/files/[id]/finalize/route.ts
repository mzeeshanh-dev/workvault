import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { fileService } from "@/modules/files/file.service";
import { actorFrom, finalizeSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const input = parseWith(finalizeSchema, await readJson(req));
    return fileService.finalizeUpload(actorFrom(auth), toObjectId(params.id, "file identifier"), input);
  },
  { access: "write" }
);
