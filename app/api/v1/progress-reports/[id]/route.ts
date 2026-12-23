import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { progressService, reportUpdateSchema } from "@/modules/progress/progress.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) => progressService.getReport(auth.workspaceObjectId, toObjectId(params.id, "report identifier")));

export const PATCH = authedRoute<P>(
  async ({ req, auth, params }) =>
    progressService.updateReport(auth.workspaceObjectId, toObjectId(params.id, "report identifier"), parseWith(reportUpdateSchema, await readJson(req))),
  { access: "write" }
);

export const DELETE = authedRoute<P>(
  async ({ auth, params }) => progressService.deleteReport(auth.workspaceObjectId, toObjectId(params.id, "report identifier")),
  { access: "admin" }
);
