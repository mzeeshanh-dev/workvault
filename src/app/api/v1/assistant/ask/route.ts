import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { assistantService, MAX_QUESTION_CHARS } from "@/modules/assistant/assistant.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  conversationId: objectIdSchema.optional(),
  question: z.string().trim().min(1, "Ask a question").max(MAX_QUESTION_CHARS),
  /** Empty or omitted = all projects in the active workspace. */
  projectIds: z.array(objectIdSchema).max(50).default([]),
  /** `interview` organizes the answer as a spoken explanation of real, recorded work. */
  mode: z.enum(["records", "interview"]).default("records"),
});

/** Answers a question from the user's own records using server-side retrieval tools. */
export const POST = authedRoute(
  async ({ req, auth }) => {
    const input = parseWith(schema, await readJson(req));
    return assistantService.ask(auth.workspaceObjectId, auth.userObjectId, {
      conversationId: input.conversationId ? toObjectId(input.conversationId) : undefined,
      question: input.question,
      projectIds: input.projectIds.map((id) => toObjectId(id)),
      mode: input.mode,
    });
  },
  { rateLimit: RATE_LIMITS.assistant }
);
