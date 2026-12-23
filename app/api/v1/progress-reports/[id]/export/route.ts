import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { ValidationError } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { progressService } from "@/modules/progress/progress.service";
import { progressToDocx, progressToPdf } from "@/modules/progress/progress-export";
import { contentDisposition } from "@/modules/documents/document-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** `?format=docx|pdf&from=YYYY-MM-DD&to=YYYY-MM-DD` — both dates must have entries. */
export const GET = authedRoute<{ id: string }>(async ({ req, auth, params }) => {
  const q = req.nextUrl.searchParams;
  const format = q.get("format") ?? "pdf";
  if (format !== "pdf" && format !== "docx") throw new ValidationError("format must be 'pdf' or 'docx'");
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const reportId = toObjectId(params.id, "report identifier");

  await progressService.validateRange(auth.workspaceObjectId, reportId, from, to);
  const report = await progressService.getReport(auth.workspaceObjectId, reportId);
  const entries = await progressService.listEntries(auth.workspaceObjectId, reportId, { from, to });

  const source = {
    title: report.title,
    projectName: (report.projectId as unknown as { name?: string })?.name ?? "",
    from,
    to,
    columns: report.columns,
    entries: entries.map((e) => ({ date: e.date, values: e.values ?? {} })),
  };
  const name = `${slugify(report.title) || "progress-report"}-${from}-to-${to}`;
  const buffer = format === "pdf" ? await progressToPdf(source) : await progressToDocx(source);

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": contentDisposition(`${name}.${format}`),
      "Cache-Control": "no-store",
    },
  });
});
