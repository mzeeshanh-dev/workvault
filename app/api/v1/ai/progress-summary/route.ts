import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { aiStructuredService } from "@/modules/ai-writing/ai-structured.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  reportId: objectIdSchema,
  text: z.string().max(10_000),
  context: z.record(z.string().max(200)).default({}),
});

/** AI Progress Summarizer: professional wording + extracted fields. Nothing is saved here. */
export const POST = authedRoute(
  async ({ req, auth }) => {
    checkRateLimit(auth.userId, { windowMs: 60_000, max: 20, keyPrefix: "ai-writing" });
    const input = parseWith(schema, await readJson(req));
    return aiStructuredService.progressSummary(auth.workspaceObjectId, auth.userObjectId, {
      reportId: toObjectId(input.reportId),
      text: input.text,
      context: input.context,
    });
  },
  { access: "write" }
);
