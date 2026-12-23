import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { IProgressColumn } from "@/infrastructure/database/models/ProgressReport";

export interface ProgressExportSource {
  title: string;
  projectName: string;
  from: string;
  to: string;
  columns: IProgressColumn[];
  entries: Array<{ date: string; values: Record<string, string>; author?: string }>;
}

const FONT = "Calibri";

function formatDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

function headers(src: ProgressExportSource): string[] {
  return ["Date", ...src.columns.map((c) => c.label)];
}

function rows(src: ProgressExportSource): string[][] {
  // Oldest first reads naturally in a report.
  return [...src.entries]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((e) => [formatDate(e.date), ...src.columns.map((c) => e.values[c.key] ?? "")]);
}

function subtitle(src: ProgressExportSource) {
  return `Project: ${src.projectName}   ·   Period: ${formatDate(src.from)} – ${formatDate(src.to)}   ·   Entries: ${src.entries.length}`;
}

/** Landscape A4 Word report with a shaded header row. */
export async function progressToDocx(src: ProgressExportSource): Promise<Buffer> {
  const head = headers(src);
  const border = { style: BorderStyle.SINGLE, size: 4, color: "BFBFBF" };
  const cellBorders = { top: border, bottom: border, left: border, right: border };
  const widths = head.map((_, i) => (i === 0 ? 12 : src.columns[i - 1]?.kind === "longtext" ? 40 : 14));
  const total = widths.reduce((a, b) => a + b, 0);

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        tableHeader: true,
        children: head.map(
          (h, i) =>
            new TableCell({
              borders: cellBorders,
              width: { size: (widths[i] / total) * 100, type: WidthType.PERCENTAGE },
              shading: { type: ShadingType.CLEAR, fill: "1F3864", color: "auto" },
              children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: "FFFFFF", font: FONT, size: 20 })] })],
            })
        ),
      }),
      ...rows(src).map(
        (r, ri) =>
          new TableRow({
            children: r.map(
              (v, i) =>
                new TableCell({
                  borders: cellBorders,
                  width: { size: (widths[i] / total) * 100, type: WidthType.PERCENTAGE },
                  shading: ri % 2 ? { type: ShadingType.CLEAR, fill: "F2F2F2", color: "auto" } : undefined,
                  children: (v || " ").split(/\n+/).map((line) => new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: line, font: FONT, size: 20 })] })),
                })
            ),
          })
      ),
    ],
  });

  const doc = new Document({
    creator: "WorkVault",
    title: src.title,
    styles: { default: { document: { run: { font: FONT, size: 22 } } } },
    sections: [
      {
        properties: { page: { size: { orientation: PageOrientation.LANDSCAPE }, margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } },
        children: [
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, children: [new TextRun({ text: src.title, bold: true, size: 36, font: FONT, color: "1F3864" })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 300 }, children: [new TextRun({ text: subtitle(src), size: 20, font: FONT, color: "595959" })] }),
          table,
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** Landscape A4 PDF report with a repeated header row (pdfkit, standard Helvetica fonts). */
export async function progressToPdf(src: ProgressExportSource): Promise<Buffer> {
  const PDFDocument = (await import("pdfkit")).default;
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, info: { Title: src.title, Creator: "WorkVault" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  const head = headers(src);
  const pageWidth = doc.page.width - 72;
  const weights = head.map((_, i) => (i === 0 ? 12 : src.columns[i - 1]?.kind === "longtext" ? 40 : 14));
  const totalW = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / totalW) * pageWidth);
  const pad = 5;

  doc.font("Helvetica-Bold").fontSize(16).fillColor("#1F3864").text(src.title, { align: "center" });
  doc.moveDown(0.3).font("Helvetica").fontSize(9).fillColor("#595959").text(subtitle(src), { align: "center" });
  doc.moveDown(1);

  const drawRow = (cells: string[], header: boolean, shade: boolean) => {
    doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(9);
    const heights = cells.map((c, i) => doc.heightOfString(c || " ", { width: widths[i] - pad * 2 }));
    const h = Math.max(...heights) + pad * 2;
    if (doc.y + h > doc.page.height - 36) {
      doc.addPage();
      if (!header) drawRow(head, true, false);
      doc.font("Helvetica").fontSize(9);
    }
    const y = doc.y;
    let x = 36;
    cells.forEach((c, i) => {
      if (header) doc.rect(x, y, widths[i], h).fill("#1F3864");
      else if (shade) doc.rect(x, y, widths[i], h).fill("#F2F2F2");
      doc.rect(x, y, widths[i], h).lineWidth(0.5).strokeColor("#BFBFBF").stroke();
      doc.fillColor(header ? "#FFFFFF" : "#1A1A1A").text(c || " ", x + pad, y + pad, { width: widths[i] - pad * 2 });
      x += widths[i];
    });
    doc.x = 36;
    doc.y = y + h;
  };

  drawRow(head, true, false);
  rows(src).forEach((r, i) => drawRow(r, false, i % 2 === 1));
  doc.end();
  return done;
}
