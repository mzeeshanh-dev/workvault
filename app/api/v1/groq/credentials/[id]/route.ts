import { z } from "zod";
import { authedRoute, readJson } from "@/lib/http/route";
import { parseWith, toObjectId } from "@/lib/validation";
import { groqService } from "@/modules/groq/groq.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z
  .object({
    label: z.string().trim().min(1).max(80).optional(),
    isActive: z.boolean().optional(),
    preferredModel: z.string().trim().min(1).max(100).optional(),
    organizationName: z.string().trim().min(1).max(80).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: "Nothing to update" });

type P = { id: string };

export const PATCH = authedRoute<P>(async ({ req, auth, params }) => {
  const input = parseWith(updateSchema, await readJson(req));
  return groqService.updateCredential(auth.userObjectId, toObjectId(params.id, "credential identifier"), input);
});

export const DELETE = authedRoute<P>(async ({ auth, params }) =>
  groqService.deleteCredential(auth.userObjectId, toObjectId(params.id, "credential identifier"))
);
