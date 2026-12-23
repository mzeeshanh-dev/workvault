import { authedRoute } from "@/lib/http/route";
import { assistantService } from "@/modules/assistant/assistant.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The caller's own conversations in the active workspace. */
export const GET = authedRoute(async ({ auth }) => assistantService.listConversations(auth.workspaceObjectId, auth.userObjectId));
