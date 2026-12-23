import { authedRoute } from "@/lib/http/route";
import { env } from "@/lib/config/env";
import { ALLOWED_MIME_TYPES, fileService } from "@/modules/files/file.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lets the UI explain why uploads are unavailable instead of failing on click. */
export const GET = authedRoute(async () => ({
  configured: fileService.isConfigured(),
  maxBytes: env.fileMaxBytes,
  allowedMimeTypes: Object.keys(ALLOWED_MIME_TYPES),
}));
