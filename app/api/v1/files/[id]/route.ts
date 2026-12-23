import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { fileService } from "@/modules/files/file.service";
import { actorFrom } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const DELETE = authedRoute<{ id: string }>(
  async ({ auth, params }) => fileService.deleteFile(actorFrom(auth), toObjectId(params.id, "file identifier")),
  { access: "write" }
);
