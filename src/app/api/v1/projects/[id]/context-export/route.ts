import { authedRoute, fileResponse } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { contentDisposition } from "@/modules/documents/document-export";
import { projectContextExporter } from "@/modules/projects/project-context-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Markdown project brief for AI coding agents, built only from saved records. `?inline=1` returns JSON. */
export const GET = authedRoute<{ id: string }>(
  async ({ req, auth, params }) => {
    const { filename, markdown } = await projectContextExporter.build(scopeFrom(auth), toObjectId(params.id, "project identifier"));
    if (req.nextUrl.searchParams.get("inline") === "1") return { filename, markdown };
    return fileResponse(markdown, "text/markdown; charset=utf-8", contentDisposition(filename));
  },
  { rateLimit: RATE_LIMITS.export }
);
