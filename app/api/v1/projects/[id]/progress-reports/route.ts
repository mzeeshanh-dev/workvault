import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { verifyProjectAccess } from "@/lib/security/auth-context";
import { progressService, reportInputSchema } from "@/modules/progress/progress.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ auth, params }) => {
  const project = await verifyProjectAccess(auth, params.id);
  return progressService.listReports(auth.workspaceObjectId, project._id);
});

/** Columns are optional on create; the default engineering work-log columns are used. */
export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const project = await verifyProjectAccess(auth, params.id);
    const input = parseWith(reportInputSchema.partial({ columns: true, cadence: true }), await readJson(req));
    const report = await progressService.createReport(auth.workspaceObjectId, project._id, auth.userObjectId, input);
    return NextResponse.json({ success: true, data: report }, { status: 201 });
  },
  { access: "write" }
);
