import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { groqService } from "@/modules/groq/groq.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const addSchema = z.object({
  label: z.string().trim().max(80).default(""),
  apiKey: z.string().trim().min(1, "API key is required").max(200),
  organizationName: z.string().trim().max(80).optional(),
  preferredModel: z.string().trim().max(100).optional(),
});

/** Credentials are personal (per user), not per workspace. Keys are never returned, only masked. */
export const GET = authedRoute(async ({ auth }) => groqService.listCredentials(auth.userObjectId));

export const POST = authedRoute(async ({ req, auth }) => {
  checkRateLimit(auth.userId, { windowMs: 60_000, max: 10, keyPrefix: "groq-add" });
  const input = parseWith(addSchema, await readJson(req));
  const result = await groqService.addCredential(auth.userObjectId, input);
  return NextResponse.json({ success: true, data: result }, { status: 201 });
});
