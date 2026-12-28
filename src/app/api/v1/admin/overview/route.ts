import { authedRoute } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { adminAnalyticsService } from "@/modules/admin/admin-analytics.service";
import { adminTimeZone } from "@/modules/admin/admin-context";
import { daysQuerySchema } from "@/modules/admin/admin.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** `GET /api/v1/admin/overview?days=30` — platform totals and daily series (Super Admin). */
export const GET = authedRoute(
  async ({ req, auth }) => {
    const { days } = parseWith(daysQuerySchema, searchParamsToObject(req.nextUrl.searchParams));
    return adminAnalyticsService.overview(await adminTimeZone(auth), days);
  },
  { access: "superadmin" }
);
