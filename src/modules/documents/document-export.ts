import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ParagraphChild,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { TiptapNode, toMarkdown } from "@/lib/documents/tiptap";

const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3] as const;
const FONT = "Calibri";
const CODE_FONT = "Consolas";
const ACCENT = "1F3864";
/** Twips: 1.15 line spacing (Word "Multiple 1.15" = 276/240). */
const LINE_115 = 276;
const A4 = { width: 11906, height: 16838 };

const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

export interface ExportSource {
  title: string;
  content: unknown;
  projectName?: string;
  updatedAt?: Date;
}

export function exportMarkdown(source: ExportSource): string {
  const root = source.content as TiptapNode;
  const first = root?.content?.[0];
  // Templates start with the title as H1; don't print it twice.
  const hasTitle = first?.type === "heading" && Number(first.attrs?.level) === 1;
  return hasTitle ? toMarkdown(source.content) : `# ${source.title}\n\n${toMarkdown(source.content)}`;
}

/** `16px` → half-points for docx. */
function halfPoints(size: unknown): number | undefined {
  const px = typeof size === "string" ? parseFloat(size) : NaN;
  return Number.isFinite(px) ? Math.round(px * 0.75 * 2) : undefined;
}

function paragraphProps(n: TiptapNode) {
  const align = typeof n.attrs?.textAlign === "string" ? ALIGN[n.attrs.textAlign] : undefined;
  const lh = Number(n.attrs?.lineHeight);
  return {
    ...(align ? { alignment: align } : {}),
    ...(Number.isFinite(lh) && lh > 0 ? { spacing: { line: Math.round(lh * 240), after: 160 } } : {}),
  };
}

function runs(nodes: TiptapNode[] = [], extra: { italics?: boolean } = {}): ParagraphChild[] {
  const out: ParagraphChild[] = [];
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      out.push(new TextRun({ text: "", break: 1 }));
      continue;
    }
    if (typeof node.text !== "string") {
      out.push(...runs(node.content, extra));
      continue;
    }
    const marks = new Set((node.marks ?? []).map((m) => m.type));
    const style = node.marks?.find((m) => m.type === "textStyle");
    const options = {
      text: node.text,
      bold: marks.has("bold"),
      italics: marks.has("italic") || extra.italics,
      strike: marks.has("strike"),
      underline: marks.has("underline") ? {} : undefined,
      font: marks.has("code") ? CODE_FONT : undefined,
      size: halfPoints(style?.attrs?.fontSize),
    };
    const link = node.marks?.find((m) => m.type === "link");
    const href = typeof link?.attrs?.href === "string" ? link.attrs.href : undefined;
    out.push(
      href && /^(https?:|mailto:)/i.test(href)
        ? new ExternalHyperlink({ link: href, children: [new TextRun({ ...options, style: "Hyperlink" })] })
        : new TextRun(options)
    );
  }
  return out;
}

class DocxBuilder {
  private orderedInstance = 0;

  blocks(nodes: TiptapNode[] = [], level = 0): Array<Paragraph | Table> {
    return nodes.flatMap((n) => this.block(n, level));
  }

  private block(n: TiptapNode, level: number): Array<Paragraph | Table> {
    switch (n.type) {
      case "heading": {
        const idx = Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 3) - 1;
        const props = paragraphProps(n);
        return [
          new Paragraph({
            heading: HEADINGS[idx],
            // H1 is the document title: centered unless aligned otherwise.
            ...(idx === 0 && !props.alignment ? { alignment: AlignmentType.CENTER } : {}),
            ...props,
            children: runs(n.content),
          }),
        ];
      }
      case "paragraph":
        return [new Paragraph({ ...paragraphProps(n), children: runs(n.content) })];
      case "blockquote":
        return (n.content ?? []).map(
          (p) =>
            new Paragraph({
              ...paragraphProps(p),
              children: runs(p.content, { italics: true }),
              indent: { left: 567 },
              border: { left: { style: BorderStyle.SINGLE, size: 12, color: "BFBFBF", space: 8 } },
            })
        );
      case "callout":
        return (n.content ?? []).map(
          (p) =>
            new Paragraph({
              ...paragraphProps(p),
              children: runs(p.content),
              shading: { type: ShadingType.CLEAR, fill: "FFF4D6", color: "auto" },
              border: { left: { style: BorderStyle.SINGLE, size: 18, color: "D6AA55", space: 8 } },
            })
        );
      case "codeBlock": {
        const text = (n.content ?? []).map((c) => c.text ?? "").join("");
        return text.split("\n").map(
          (line) =>
            new Paragraph({
              children: [new TextRun({ text: line || " ", font: CODE_FONT, size: 18 })],
              shading: { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" },
              spacing: { after: 0, line: 240 },
            })
        );
      }
      case "horizontalRule":
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "BFBFBF", space: 1 } } })];
      case "taskList":
        return (n.content ?? []).flatMap((item) =>
          (item.content ?? []).map(
            (child, idx) =>
              new Paragraph({
                indent: { left: 360 * (level + 1) },
                children: [...(idx === 0 ? [new TextRun({ text: item.attrs?.checked ? "☑ " : "☐ ", font: "Segoe UI Symbol" })] : []), ...runs(child.content)],
              })
          )
        );
      case "bulletList":
      case "orderedList": {
        const instance = n.type === "orderedList" ? ++this.orderedInstance : 0;
        return (n.content ?? []).flatMap((item) =>
          (item.content ?? []).flatMap((child, idx) => {
            if (child.type === "paragraph" && idx === 0) {
              return [
                new Paragraph({
                  ...paragraphProps(child),
                  children: runs(child.content),
                  spacing: { after: 60, line: LINE_115 },
                  ...(n.type === "bulletList"
                    ? { bullet: { level: Math.min(level, 8) } }
                    : { numbering: { reference: "ordered", level: Math.min(level, 8), instance } }),
                }),
              ];
            }
            return this.block(child, level + 1);
          })
        );
      }
      case "table": {
        const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
        const borders = { top: border, bottom: border, left: border, right: border };
        return [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: (n.content ?? []).map(
              (row) =>
                new TableRow({
                  children: (row.content ?? []).map((cell) => {
                    const header = cell.type === "tableHeader";
                    return new TableCell({
                      borders,
                      shading: header ? { type: ShadingType.CLEAR, fill: ACCENT, color: "auto" } : undefined,
                      margins: { top: 60, bottom: 60, left: 100, right: 100 },
                      children: (cell.content ?? []).map(
                        (p) =>
                          new Paragraph({
                            spacing: { after: 0 },
                            children: runs(p.content).length
                              ? header
                                ? (p.content ?? []).map((t) => new TextRun({ text: t.text ?? "", bold: true, color: "FFFFFF" }))
                                : runs(p.content)
                              : [new TextRun("")],
                          })
                      ),
                    });
                  }),
                })
            ),
          }),
          new Paragraph({ spacing: { after: 120 } }),
        ];
      }
      default:
        return this.blocks(n.content, level);
    }
  }
}

export async function exportDocx(source: ExportSource): Promise<Buffer> {
  const root = source.content as TiptapNode;
  const first = root?.content?.[0];
  const hasTitle = first?.type === "heading" && Number(first.attrs?.level) === 1;
  const body = new DocxBuilder().blocks(root?.content ?? []);

  const doc = new Document({
    creator: "WorkVault",
    title: source.title,
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, color: "1A1A1A" }, paragraph: { spacing: { after: 160, line: LINE_115 } } },
        heading1: { run: { font: FONT, size: 36, bold: true, color: ACCENT }, paragraph: { spacing: { before: 0, after: 240 } } },
        heading2: { run: { font: FONT, size: 28, bold: true, color: ACCENT }, paragraph: { spacing: { before: 280, after: 120 } } },
        heading3: { run: { font: FONT, size: 24, bold: true, color: "2F5496" }, paragraph: { spacing: { before: 200, after: 80 } } },
        title: { run: { font: FONT, size: 40, bold: true, color: ACCENT }, paragraph: { alignment: AlignmentType.CENTER, spacing: { after: 120 } } },
      },
    },
    numbering: {
      config: [
        {
          reference: "ordered",
          levels: Array.from({ length: 9 }, (_, level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.START,
            style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
          })),
        },
      ],
    },
    sections: [
      {
        properties: { page: { size: A4, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
        children: [
          ...(hasTitle ? body.slice(0, 1) : [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(source.title)] })]),
          ...(source.projectName
            ? [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 360 }, children: [new TextRun({ text: `Project: ${source.projectName}`, color: "595959", size: 20 })] })]
            : []),
          ...(hasTitle ? body.slice(1) : body),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/** RFC 6266-safe filename: ASCII fallback plus UTF-8 variant. */
export function contentDisposition(filename: string): string {
  const ascii = filename.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
