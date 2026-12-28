import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { groqCredentialService } from "@/modules/groq/groq-credential.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = authedRoute<{ id: string }>(
  async ({ auth, params }) => groqCredentialService.testCredential(auth.userObjectId, toObjectId(params.id, "credential identifier")),
  { rateLimit: RATE_LIMITS.groqKeyChange }
);
