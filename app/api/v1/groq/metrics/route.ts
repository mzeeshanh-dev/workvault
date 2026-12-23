import { authedRoute } from "@/lib/http/route";
import { groqService } from "@/modules/groq/groq.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Usage, quota-group state and recent calls for the AI Providers dashboard. */
export const GET = authedRoute(async ({ auth }) => groqService.getUsageOverview(auth.userObjectId));
