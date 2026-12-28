import { NextResponse } from "next/server";
import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { groqCredentialService } from "@/modules/groq/groq-credential.service";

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
export const GET = authedRoute(async ({ auth }) => groqCredentialService.listCredentials(auth.userObjectId));

export const POST = authedRoute(async ({ req, auth }) => {
  const input = parseWith(addSchema, await readJson(req));
  const result = await groqCredentialService.addCredential(auth.userObjectId, input);
  return NextResponse.json({ success: true, data: result }, { status: 201 });
}, { rateLimit: RATE_LIMITS.groqKeyChange });
