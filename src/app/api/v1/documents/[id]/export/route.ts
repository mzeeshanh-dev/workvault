import { authedRoute } from "@/lib/http/route";
import { toObjectId } from "@/lib/validation";
import { ValidationError } from "@/lib/errors";
import { slugify } from "@/lib/utils";
import { documentService } from "@/modules/documents/document.service";
import { contentDisposition, exportDocx, exportMarkdown } from "@/modules/documents/document-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = authedRoute<{ id: string }>(async ({ req, auth, params }) => {
  const format = req.nextUrl.searchParams.get("format") ?? "docx";
  if (format !== "docx" && format !== "md") throw new ValidationError("format must be 'docx' or 'md'");

  const doc = await documentService.getDocument(auth.workspaceObjectId, toObjectId(params.id, "document identifier"));
  const project = doc.projectId as unknown as { name?: string } | null;
  const source = { title: doc.title, content: doc.content, projectName: project?.name };
  const base = slugify(doc.title) || "document";

  if (format === "md") {
    return new Response(exportMarkdown(source), {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": contentDisposition(`${base}.md`),
        "Cache-Control": "no-store",
      },
    });
  }

  const buffer = await exportDocx(source);
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": contentDisposition(`${base}.docx`),
      "Cache-Control": "no-store",
    },
  });
});
