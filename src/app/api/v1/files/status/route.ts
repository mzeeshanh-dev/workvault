import { authedRoute } from "@/lib/http/route";
import { env } from "@/lib/config/env";
import { fileService } from "@/modules/files/file.service";
import { ACCEPTED_EXTENSIONS } from "@/modules/ingestion/file-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Lets the UI explain why uploads are unavailable instead of failing on click. */
export const GET = authedRoute(async () => ({
  configured: fileService.isConfigured(),
  maxBytes: env.fileMaxBytes,
  acceptedExtensions: ACCEPTED_EXTENSIONS,
}));
