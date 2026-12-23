import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { entryInputSchema, progressService } from "@/modules/progress/progress.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = authedRoute<P>(async ({ req, auth, params }) => {
  const q = req.nextUrl.searchParams;
  return progressService.listEntries(auth.workspaceObjectId, toObjectId(params.id, "report identifier"), {
    from: q.get("from") ?? undefined,
    to: q.get("to") ?? undefined,
  });
});

export const POST = authedRoute<P>(
  async ({ req, auth, params }) => {
    const input = parseWith(entryInputSchema, await readJson(req));
    const entry = await progressService.addEntry(auth.workspaceObjectId, toObjectId(params.id, "report identifier"), auth.userObjectId, input);
    return NextResponse.json({ success: true, data: entry }, { status: 201 });
  },
  { access: "write" }
);
