import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { adminAnalyticsService } from "@/modules/admin/admin-analytics.service";
import { logsQuerySchema } from "@/modules/admin/admin.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `GET /api/v1/admin/logs?level=&q=&page=` — persisted server warnings and errors (Super Admin). */
export const GET = authedRoute(
  async ({ req }) => {
    const result = await adminAnalyticsService.logs(parseWith(logsQuerySchema, searchParamsToObject(req.nextUrl.searchParams)));
    return NextResponse.json({ success: true, data: result.data, summary: result.summary, pagination: result.pagination });
  },
  { access: "superadmin" }
);
