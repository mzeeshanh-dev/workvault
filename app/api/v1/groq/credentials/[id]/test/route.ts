import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { groqService } from "@/modules/groq/groq.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export const POST = authedRoute<{ id: string }>(async ({ auth, params }) => {
  checkRateLimit(auth.userId, { windowMs: 60_000, max: 10, keyPrefix: "groq-test" });
  return groqService.testCredential(auth.userObjectId, toObjectId(params.id, "credential identifier"));
});
