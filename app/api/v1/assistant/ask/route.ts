import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { assistantService, MAX_QUESTION_CHARS } from "@/modules/assistant/assistant.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  conversationId: objectIdSchema.optional(),
  question: z.string().trim().min(1, "Ask a question").max(MAX_QUESTION_CHARS),
  /** Empty or omitted = all projects in the active workspace. */
  projectIds: z.array(objectIdSchema).max(50).default([]),
});

/** Answers a question from the user's own records (documents, progress entries, project details). */
export const POST = authedRoute(async ({ req, auth }) => {
  checkRateLimit(auth.userId, { windowMs: 60_000, max: 20, keyPrefix: "assistant" });
  const input = parseWith(schema, await readJson(req));
  return assistantService.ask(auth.workspaceObjectId, auth.userObjectId, {
    conversationId: input.conversationId ? toObjectId(input.conversationId) : undefined,
    question: input.question,
    projectIds: input.projectIds.map((id) => toObjectId(id)),
  });
});
