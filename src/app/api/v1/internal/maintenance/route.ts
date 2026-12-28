import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/infrastructure/database/mongodb";
import { env } from "@/lib/config/env";
import { formatErrorResponse, ServiceUnavailableError, UnauthorizedError } from "@/lib/errors";
import { maintenanceService } from "@/modules/maintenance/maintenance.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

/**
 * Vercel Cron target (see vercel.json): resumes unfinished file deletions, document ingestion
 * and AI enrichment. Requires `Authorization: Bearer $CRON_SECRET`; not callable by users.
 */
export async function GET(req: NextRequest) {
  const requestId = crypto.randomUUID();
  try {
    const secret = env.cronSecret;
    if (!secret) throw new ServiceUnavailableError("CRON_SECRET is not configured", "CRON_NOT_CONFIGURED");
    if (!authorized(req, secret)) throw new UnauthorizedError("Invalid cron credentials", "CRON_UNAUTHORIZED");
    await connectToDatabase();
    const report = await maintenanceService.run();
    return NextResponse.json({ success: true, data: report }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return formatErrorResponse(err, requestId);
  }
}
