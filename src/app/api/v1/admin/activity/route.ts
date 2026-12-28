import { NextResponse } from "next/server";
import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { adminAnalyticsService } from "@/modules/admin/admin-analytics.service";
import { activityQuerySchema } from "@/modules/admin/admin.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `GET /api/v1/admin/activity?action=&userId=&q=&page=` — the platform audit trail (Super Admin). */
export const GET = authedRoute(
  async ({ req }) => {
    const result = await adminAnalyticsService.activity(parseWith(activityQuerySchema, searchParamsToObject(req.nextUrl.searchParams)));
    return NextResponse.json({ success: true, data: result.data, actions: result.actions, pagination: result.pagination });
  },
  { access: "superadmin" }
);
