import { authedRoute } from "@/lib/http/route";
import { ValidationError } from "@/lib/errors";
import { templateService } from "@/modules/templates/template.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reads the headings of an uploaded .docx/.md/.txt (multipart field `file`, ≤ 2 MB) and returns the
 * section outline for review. Nothing is stored; the user saves the reviewed outline separately.
 */
export const POST = authedRoute(
  async ({ req }) => {
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof Blob) || !("name" in file)) throw new ValidationError("Attach a file in the `file` field");
    const name = String((file as File).name);
    const sections = await templateService.parseUpload(name, Buffer.from(await file.arrayBuffer()));
    return { filename: name, sections };
  },
  { access: "write" }
);
