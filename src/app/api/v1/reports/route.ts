import { authedRoute, fileResponse } from "@/lib/http/route";
import { parseWith, searchParamsToObject } from "@/lib/validation";
import { scopeFrom } from "@/lib/security/access-scope";
import { RATE_LIMITS } from "@/lib/security/rate-limit";
import { slugify } from "@/lib/utils";
import { contentDisposition } from "@/modules/documents/document-export";
import { reportQuerySchema, reportService } from "@/modules/reports/report.service";
import { REPORT_MIME, renderReport } from "@/modules/reports/report-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * `GET /api/v1/reports?projectId=&from=YYYY-MM-DD&to=YYYY-MM-DD&grouping=daily|weekly|monthly&format=pdf|docx|csv|md`
 * — a progress report generated from saved entries. `format=json` returns the data for preview.
 */
export const GET = authedRoute(
  async ({ req, auth }) => {
    const params = searchParamsToObject(req.nextUrl.searchParams);
    const preview = params.format === "json";
    const query = parseWith(reportQuerySchema, { ...params, format: preview ? "pdf" : params.format });
    const report = await reportService.build(scopeFrom(auth), query);
    if (preview) return report;

    const body = await renderReport(report, query.format);
    const name = `${slugify(report.projectNames.length === 1 ? report.projectNames[0] : "all-projects") || "progress"}-progress-${query.from}-to-${query.to}.${query.format}`;
    return fileResponse(body, REPORT_MIME[query.format], contentDisposition(name));
  },
  { rateLimit: RATE_LIMITS.export }
);
