import { NextResponse } from "next/server";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith } from "@/lib/validation";
import { verifyProjectAccess } from "@/lib/security/auth-context";
import { scopeFrom } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { fileService } from "@/modules/files/file.service";
import { uploadIntentSchema } from "@/modules/files/file.schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Step 1 of an upload: validate and return a signed, direct-to-Cloudinary upload. */
export const POST = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const project = await verifyProjectAccess(auth, params.id);
    const input = parseWith(uploadIntentSchema, await readJson(req));
    const intent = await fileService.createUploadIntent(scopeFrom(auth), project._id, input);
    return NextResponse.json({ success: true, data: intent }, { status: 201 });
  },
  { access: "write", rateLimit: RATE_LIMITS.upload }
);
