import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { groqCredentialService } from "@/modules/groq/groq-credential.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limit = z.number().int().positive().max(1_000_000_000).nullable().optional();

/** Limits copied from the Groq console for dimensions Groq does not report in headers (RPM, TPD). */
const schema = z.object({
  requestsPerMinute: limit,
  requestsPerDay: limit,
  tokensPerMinute: limit,
  tokensPerDay: limit,
});

export const PATCH = authedRoute<{ id: string }>(async ({ req, auth, params }) => {
  const input = parseWith(schema, await readJson(req));
  const limits = Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === "number"));
  return groqCredentialService.updateQuotaGroupLimits(auth.userObjectId, toObjectId(params.id, "quota group identifier"), limits);
});
