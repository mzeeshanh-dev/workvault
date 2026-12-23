import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { objectIdSchema, parseWith, toObjectId } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { aiStructuredService } from "@/modules/ai-writing/ai-structured.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({ documentId: objectIdSchema, text: z.string().max(30_000) });

/** AI Documenter: returns a proposed section structure; the editor decides whether to apply it. */
export const POST = authedRoute(
  async ({ req, auth }) => {
    checkRateLimit(auth.userId, { windowMs: 60_000, max: 20, keyPrefix: "ai-writing" });
    const input = parseWith(schema, await readJson(req));
    return aiStructuredService.documentStructure(auth.workspaceObjectId, auth.userObjectId, { documentId: toObjectId(input.documentId), text: input.text });
  },
  { access: "write" }
);
