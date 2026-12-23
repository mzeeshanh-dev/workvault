import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { WRITING_ACTIONS } from "@/lib/ai/writing-actions";
import { aiWritingService } from "@/modules/ai-writing/ai-writing.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  documentId: objectIdSchema,
  action: z.enum(WRITING_ACTIONS),
  // The service enforces the precise limit with a clearer message; this only bounds the body.
  text: z.string().max(20_000),
});

export const POST = authedRoute(
  async ({ req, auth }) => {
    // Per-user guard against accidental bursts (each call spends the user's own Groq quota).
    checkRateLimit(auth.userId, { windowMs: 60_000, max: 20, keyPrefix: "ai-writing" });
    const input = parseWith(schema, await readJson(req));
    return aiWritingService.propose(auth.workspaceObjectId, auth.userObjectId, {
      documentId: toObjectId(input.documentId),
      action: input.action,
      text: input.text,
    });
  },
  { access: "write" }
);
