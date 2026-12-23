import { authedRoute } from "@/lib/http/route";
import { dashboardService } from "@/modules/dashboard/dashboard.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute(async ({ auth }) => dashboardService.getStats(auth.workspaceObjectId, auth.userObjectId));
