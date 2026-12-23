import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { entryInputSchema, progressService } from "@/modules/progress/progress.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) =>
    progressService.updateEntry(auth.workspaceObjectId, toObjectId(params.id, "entry identifier"), auth.userObjectId, parseWith(entryInputSchema, await readJson(req))),
  { access: "write" }
);

export const DELETE = authedRoute<P>(
  async ({ auth, params }) => progressService.deleteEntry(auth.workspaceObjectId, toObjectId(params.id, "entry identifier")),
  { access: "write" }
);
