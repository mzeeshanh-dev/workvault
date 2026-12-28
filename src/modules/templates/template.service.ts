import "server-only";
import mongoose from "mongoose";
import { z } from "zod";
import { DocumentTemplate } from "@/infrastructure/database/models/DocumentTemplate";
import { AuditLog } from "@/infrastructure/database/models/AuditLog";
import { BUILTIN_TEMPLATES, SECTION_LAYOUTS, SectionLayout, TemplateDefinition, TemplateSection, findBuiltinTemplate } from "@/lib/documents/templates";
import { NotFoundError, PayloadTooLargeError, ValidationError } from "@/lib/errors";

type Id = mongoose.Types.ObjectId;

export const sectionSchema = z.object({
  title: z.string().trim().min(1).max(120),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  layout: z.enum(SECTION_LAYOUTS).default("paragraph"),
  guidance: z.string().trim().max(300).optional(),
  columns: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
});

export const templateInputSchema = z.object({
  name: z.string().trim().min(1, "Template name is required").max(100),
  description: z.string().trim().max(500).default(""),
  category: z.enum(["documentation", "stakeholders"]).default("documentation"),
  mode: z.enum(["strict", "suggested"]).default("suggested"),
  sections: z.array(sectionSchema).min(1, "Add at least one section").max(40),
});

export type TemplateInput = z.infer<typeof templateInputSchema>;

export const MAX_TEMPLATE_UPLOAD_BYTES = 2 * 1024 * 1024;

function toDefinition(t: { _id: Id; name: string; description: string; category: TemplateDefinition["category"]; mode: TemplateDefinition["mode"]; sections: TemplateSection[]; source?: string; originalFilename?: string }) {
  return {
    id: t._id.toString(),
    name: t.name,
    description: t.description,
    category: t.category,
    mode: t.mode,
    source: t.source,
    originalFilename: t.originalFilename,
    sections: t.sections.map((s) => ({ title: s.title, level: s.level, layout: s.layout, guidance: s.guidance, columns: s.columns })),
    builtin: false,
  };
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

/**
 * Extracts a section outline from an uploaded document: every heading becomes a section, and the
 * block that follows it decides the layout (list → bullets/numbered, table → table with its header row).
 */
export function outlineFromHtml(html: string): TemplateSection[] {
  const sections: TemplateSection[] = [];
  const re = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>([\s\S]*?)(?=<h[1-3][^>]*>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && sections.length < 40) {
    const title = stripTags(m[2]).slice(0, 120);
    if (!title) continue;
    const body = m[3].trim();
    let layout: SectionLayout = "paragraph";
    let columns: string[] | undefined;
    if (/^<ul/i.test(body)) layout = "bullets";
    else if (/^<ol/i.test(body)) layout = "numbered";
    else if (/^<table/i.test(body)) {
      layout = "table";
      const firstRow = /<tr[^>]*>([\s\S]*?)<\/tr>/i.exec(body)?.[1] ?? "";
      columns = Array.from(firstRow.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi))
        .map((c) => stripTags(c[1]).slice(0, 60))
        .filter(Boolean)
        .slice(0, 10);
    } else if (/^<blockquote/i.test(body)) layout = "quote";
    else if (/^<pre/i.test(body)) layout = "code";
    const guidance = layout === "paragraph" ? stripTags(body).slice(0, 300) || undefined : undefined;
    sections.push({ title, level: Number(m[1]) as 1 | 2 | 3, layout, columns: columns?.length ? columns : undefined, guidance });
  }
  return sections;
}

export function outlineFromMarkdown(md: string): TemplateSection[] {
  const sections: TemplateSection[] = [];
  const lines = md.split(/\r?\n/);
  for (let i = 0; i < lines.length && sections.length < 40; i++) {
    const h = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(lines[i]);
    if (!h) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    const next = lines[j] ?? "";
    let layout: SectionLayout = "paragraph";
    let columns: string[] | undefined;
    if (/^\s*[-*+]\s+\[[ xX]\]/.test(next)) layout = "checklist";
    else if (/^\s*[-*+]\s+/.test(next)) layout = "bullets";
    else if (/^\s*\d+[.)]\s+/.test(next)) layout = "numbered";
    else if (/^\s*\|/.test(next)) {
      layout = "table";
      columns = next.split("|").map((c) => c.trim()).filter(Boolean).slice(0, 10);
    } else if (/^\s*>/.test(next)) layout = "quote";
    else if (/^\s*```/.test(next)) layout = "code";
    sections.push({ title: h[2].slice(0, 120), level: h[1].length as 1 | 2 | 3, layout, columns });
  }
  return sections;
}

export class TemplateService {
  async list(workspaceId: Id, category?: string) {
    const filter: Record<string, unknown> = { workspaceId, ...(category ? { category } : {}) };
    const custom = await DocumentTemplate.find(filter).sort({ name: 1 }).lean();
    const builtin = BUILTIN_TEMPLATES.filter((t) => !category || t.category === category);
    return [...builtin, ...custom.map(toDefinition)];
  }

  /** Resolves a built-in id or a workspace template id. */
  async resolve(workspaceId: Id, templateId?: string | null): Promise<TemplateDefinition | null> {
    if (!templateId) return null;
    const builtin = findBuiltinTemplate(templateId);
    if (builtin) return builtin;
    if (!mongoose.Types.ObjectId.isValid(templateId)) return null;
    const t = await DocumentTemplate.findOne({ _id: templateId, workspaceId }).lean();
    return t ? toDefinition(t) : null;
  }

  async create(workspaceId: Id, userId: Id, input: TemplateInput, upload?: { filename: string }) {
    const t = await DocumentTemplate.create({
      ...input,
      workspaceId,
      createdBy: userId,
      source: upload ? "uploaded" : "custom",
      originalFilename: upload?.filename,
    });
    await AuditLog.create({ actorId: userId, action: "TEMPLATE_CREATED", targetType: "TEMPLATE", targetId: t._id, workspaceId });
    return toDefinition(t);
  }

  async update(workspaceId: Id, id: Id, input: TemplateInput) {
    const t = await DocumentTemplate.findOneAndUpdate({ _id: id, workspaceId }, { $set: input }, { returnDocument: "after", runValidators: true }).lean();
    if (!t) throw new NotFoundError("Template not found", "TEMPLATE_NOT_FOUND");
    return toDefinition(t);
  }

  async remove(workspaceId: Id, id: Id) {
    const res = await DocumentTemplate.deleteOne({ _id: id, workspaceId });
    if (res.deletedCount === 0) throw new NotFoundError("Template not found", "TEMPLATE_NOT_FOUND");
    return { deleted: true };
  }

  /** Parses an uploaded .docx / .md / .txt into a section outline (not saved until the user confirms). */
  async parseUpload(filename: string, data: Buffer): Promise<TemplateSection[]> {
    if (data.length > MAX_TEMPLATE_UPLOAD_BYTES) throw new PayloadTooLargeError("Template files must be 2 MB or smaller", "TEMPLATE_TOO_LARGE");
    const ext = filename.toLowerCase().split(".").pop();
    let sections: TemplateSection[];
    if (ext === "docx") {
      const mammoth = await import("mammoth");
      const { value } = await mammoth.convertToHtml({ buffer: data });
      sections = outlineFromHtml(value);
    } else if (ext === "md" || ext === "markdown") {
      sections = outlineFromMarkdown(data.toString("utf8"));
    } else if (ext === "txt") {
      // Plain text: every short, non-empty line is treated as a section heading.
      sections = data
        .toString("utf8")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && l.length <= 80)
        .slice(0, 40)
        .map((title) => ({ title, level: 2 as const, layout: "paragraph" as const }));
    } else {
      throw new ValidationError("Upload a .docx, .md or .txt file");
    }
    if (sections.length === 0) throw new ValidationError("No headings were found in this file. Use Heading 1–3 styles (Word) or # headings (Markdown).");
    return sections;
  }
}

export const templateService = new TemplateService();
