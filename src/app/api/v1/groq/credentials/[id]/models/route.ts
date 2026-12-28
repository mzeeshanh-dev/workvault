import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { groqCredentialService } from "@/modules/groq/groq-credential.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Re-fetches the models this key can use from Groq (no tokens are spent). */
export const POST = authedRoute<{ id: string }>(async ({ auth, params }) =>
  groqCredentialService.refreshModels(auth.userObjectId, toObjectId(params.id, "credential identifier"))
);
