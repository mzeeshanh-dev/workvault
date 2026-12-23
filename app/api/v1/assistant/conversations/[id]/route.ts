import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { assistantService } from "@/modules/assistant/assistant.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type P = { id: string };

export const GET = authedRoute<P>(async ({ auth, params }) =>
  assistantService.getConversation(auth.workspaceObjectId, auth.userObjectId, toObjectId(params.id, "conversation identifier"))
);

export const DELETE = authedRoute<P>(async ({ auth, params }) =>
  assistantService.deleteConversation(auth.workspaceObjectId, auth.userObjectId, toObjectId(params.id, "conversation identifier"))
);
