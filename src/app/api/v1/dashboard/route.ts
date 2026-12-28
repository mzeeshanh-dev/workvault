import { authedRoute } from "@/lib/http/route";
import { scopeFrom } from "@/lib/security/access-scope";
import { dashboardService } from "@/modules/dashboard/dashboard.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ auth }) => dashboardService.getStats(scopeFrom(auth)));
