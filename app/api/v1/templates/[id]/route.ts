import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { templateInputSchema, templateService } from "@/modules/templates/template.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) =>
    templateService.update(auth.workspaceObjectId, toObjectId(params.id, "template identifier"), parseWith(templateInputSchema, await readJson(req))),
  { access: "write" }
);

export const DELETE = authedRoute<P>(
  async ({ auth, params }) => templateService.remove(auth.workspaceObjectId, toObjectId(params.id, "template identifier")),
  { access: "write" }
);
