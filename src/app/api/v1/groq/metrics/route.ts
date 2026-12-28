import { authedRoute } from "@/lib/http/route";
import { groqUsageService } from "@/modules/groq/groq-usage.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Usage, quota-group state and recent calls for the AI Providers dashboard. */
export const GET = authedRoute(async ({ auth }) => groqUsageService.getOverview(auth.userObjectId));
