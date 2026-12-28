import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from "docx";
import { COLUMN_WEIGHT, ReportColumnKey, formatReportDay, reportCellLines, reportColumnLabel } from "@/lib/reports/report-columns";
import { ReportData, ReportFormat } from "@/modules/reports/report.service";

/** Report palette: WorkVault ink, ember accent and sage, on white paper. */
const INK = "1E2420";
const ACCENT = "D97745";
const SAGE = "6E8A6B";
const MUTED = "6B7268";
const RULE = "D9D6CC";
const ZEBRA = "F7F5F0";
const TINT = "FBEFE7";
const FONT = "Calibri";

export const REPORT_MIME: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  csv: "text/csv; charset=utf-8",
  md: "text/markdown; charset=utf-8",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function projectLabel(r: ReportData): string {
  if (r.projectNames.length === 1) return r.projectNames[0] + (r.moduleName ? ` · ${r.moduleName}` : "");
  return r.projectNames.length ? `All projects (${r.projectNames.length})` : "All projects";
}

function reportSubject(r: ReportData): string {
  return r.projectNames.length === 1 ? `${r.projectNames[0]} progress report` : "Progress report — all projects";
}

/** The cover page's key/value block. */
function coverFacts(r: ReportData): Array<[string, string]> {
  return [
    ["Prepared by", r.preparedBy.name + (r.preparedBy.email ? ` <${r.preparedBy.email}>` : "")],
    ["Prepared for", r.preparedFor ?? "—"],
    ["Project", projectLabel(r)],
    ["Period", `${formatReportDay(r.from)}  to  ${formatReportDay(r.to)}`],
    ["Generated", `${formatReportDay(r.generatedOn)} (${r.timeZone})`],
    ...(r.workspaceName ? ([["Workspace", r.workspaceName]] as Array<[string, string]>) : []),
  ];
}

function coverStats(r: ReportData): Array<[string, string]> {
  return [
    [String(r.totals.entries), "Entries"],
    [String(r.totals.activeDays), "Active days"],
    [String(r.highlights.itemsDone), "Items done"],
    [String(r.highlights.bugsFixed), "Bugs fixed"],
  ];
}

/**
 * The cover letter, written only from the report's own numbers and names (no AI, nothing
 * that is not in the data).
 */
export function coverLetterParagraphs(r: ReportData): { greeting: string; body: string[]; closing: string[] } {
  // Written in the author's own voice: the report is their account of their work.
  const h = r.highlights;
  const body: string[] = [];
  const subject = r.projectNames.length === 1 ? `my ${r.projectNames[0]} progress report` : "my progress report for all projects";
  body.push(`Please find enclosed ${subject} for the period ${formatReportDay(r.from)} to ${formatReportDay(r.to)}.`);
  if (r.totals.entries === 0) {
    body.push("I did not record any progress in this period.");
  } else {
    const facts = [`I recorded ${plural(r.totals.entries, "progress entry", "progress entries")} across ${plural(r.totals.activeDays, "working day")}`];
    if (h.itemsDone) facts.push(`completed ${plural(h.itemsDone, "work item")}`);
    if (h.itemsInProgress) facts.push(`have ${h.itemsInProgress} in progress`);
    if (h.bugsFixed) facts.push(`fixed ${plural(h.bugsFixed, "bug")}`);
    const last = facts.length > 1 ? facts.pop() : undefined;
    body.push(`During this period ${facts.join(", ")}${last ? ` and ${last}` : ""}.`);
    if (h.modules.length) body.push(`I worked on the following modules: ${h.modules.slice(0, 8).map((m) => `${m.name} (${plural(m.entries, "entry", "entries")})`).join(", ")}.`);
    if (r.openItems.length) body.push(`I have ${plural(r.openItems.length, "open follow-up item")}, listed at the end of the report.`);
  }
  body.push("I compiled this report from the daily progress records I keep in WorkVault; each entry reflects my work as I recorded it on the day it happened.");
  return {
    greeting: `Dear ${r.preparedFor ?? "Sir/Madam"},`,
    body,
    closing: ["Kind regards,", r.preparedBy.name, ...(r.preparedBy.email ? [r.preparedBy.email] : [])],
  };
}

// ─────────────────────────────── CSV ───────────────────────────────

function csvCell(value: string): string {
  // Neutralize spreadsheet formula injection, then quote.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function reportToCsv(r: ReportData): string {
  const header = [...r.columns.map(reportColumnLabel), "AI enriched"];
  const lines = [header.map(csvCell).join(",")];
  for (const g of r.groups) {
    for (const row of g.rows) {
      const cells = r.columns.map((key) => (key === "date" ? row.date : reportCellLines(row, key, r.columns).join("\n")));
      lines.push([...cells, row.aiEnriched ? "yes" : "no"].map(csvCell).join(","));
    }
  }
  // BOM so Excel opens UTF-8 (Urdu / Roman Urdu) correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

// ─────────────────────────────── Markdown ───────────────────────────────

export function reportToMarkdown(r: ReportData): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, "<br>");
  const out = [`# ${r.title}`, "", ...coverFacts(r).map(([k, v]) => `**${k}:** ${v}  `), "", `> ${coverStats(r).map(([v, l]) => `**${v}** ${l}`).join(" · ")}`, ""];
  if (r.coverLetter) {
    const letter = coverLetterParagraphs(r);
    out.push("## Cover letter", "", letter.greeting, "", ...letter.body.flatMap((p) => [p, ""]), ...letter.closing.map((l) => `${l}  `), "");
  }
  if (r.highlights.modules.length) out.push("## Modules", "", ...r.highlights.modules.map((m) => `- ${m.name}: ${plural(m.entries, "entry", "entries")}`), "");
  if (r.totals.entries === 0) out.push("_No progress was recorded in this period._", "");
  for (const g of r.groups) {
    out.push(`## ${g.label}`, "", `| ${r.columns.map(reportColumnLabel).join(" | ")} |`, `|${r.columns.map(() => "---").join("|")}|`);
    for (const row of g.rows) out.push(`| ${r.columns.map((key) => esc(reportCellLines(row, key, r.columns).join("\n"))).join(" | ")} |`);
    out.push("");
  }
  const multi = r.projectNames.length !== 1;
  if (r.openItems.length) out.push("## Pending and follow-up items", "", ...r.openItems.map((o) => `- ${formatReportDay(o.date)}${multi ? ` (${o.project})` : ""}: ${o.text}`), "");
  if (r.documents.length) out.push("## Documents uploaded in this period", "", ...r.documents.map((d) => `- ${d.filename}${multi ? ` (${d.project})` : ""} — ${formatReportDay(d.uploaded)}`), "");
  return out.join("\n");
}

// ─────────────────────────────── DOCX ───────────────────────────────

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NONE, bottom: NONE, left: NONE, right: NONE };

function run(text: string, opts: { size?: number; bold?: boolean; color?: string; italics?: boolean } = {}) {
  return new TextRun({ text, font: FONT, size: opts.size ?? 20, bold: opts.bold, italics: opts.italics, color: opts.color ?? INK });
}

function docxCover(r: ReportData): Array<Paragraph | Table> {
  const band = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        height: { value: 3600, rule: "atLeast" },
        children: [
          new TableCell({
            borders: NO_BORDERS,
            shading: { type: ShadingType.CLEAR, fill: INK, color: "auto" },
            verticalAlign: VerticalAlign.CENTER,
            margins: { top: 400, bottom: 400, left: 500, right: 500 },
            children: [
              new Paragraph({ children: [run("WORKVAULT  ·  PROGRESS REPORT", { size: 18, bold: true, color: ACCENT })] }),
              new Paragraph({ spacing: { before: 200, after: 120 }, children: [run(r.projectNames.length === 1 ? r.projectNames[0] : "All Projects", { size: 56, bold: true, color: "FFFFFF" })] }),
              new Paragraph({ children: [run(`${formatReportDay(r.from)}  —  ${formatReportDay(r.to)}`, { size: 26, color: "E8E4DA" })] }),
              ...(r.moduleName ? [new Paragraph({ spacing: { before: 80 }, children: [run(`Module: ${r.moduleName}`, { size: 22, color: "E8E4DA" })] })] : []),
            ],
          }),
        ],
      }),
    ],
  });

  const facts = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: coverFacts(r).map(
      ([k, v]) =>
        new TableRow({
          children: [
            new TableCell({ borders: { ...NO_BORDERS, bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE } }, width: { size: 26, type: WidthType.PERCENTAGE }, children: [new Paragraph({ spacing: { before: 80, after: 80 }, children: [run(k.toUpperCase(), { size: 16, bold: true, color: MUTED })] })] }),
            new TableCell({ borders: { ...NO_BORDERS, bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE } }, width: { size: 74, type: WidthType.PERCENTAGE }, children: [new Paragraph({ spacing: { before: 80, after: 80 }, children: [run(v, { size: 21 })] })] }),
          ],
        })
    ),
  });

  const stats = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: coverStats(r).map(
          ([value, label]) =>
            new TableCell({
              borders: { ...NO_BORDERS, top: { style: BorderStyle.SINGLE, size: 18, color: ACCENT } },
              shading: { type: ShadingType.CLEAR, fill: TINT, color: "auto" },
              margins: { top: 160, bottom: 160, left: 200, right: 200 },
              children: [new Paragraph({ children: [run(value, { size: 40, bold: true, color: ACCENT })] }), new Paragraph({ children: [run(label.toUpperCase(), { size: 16, bold: true, color: MUTED })] })],
            })
        ),
      }),
    ],
  });

  return [
    band,
    new Paragraph({ spacing: { after: 360 }, children: [] }),
    facts,
    new Paragraph({ spacing: { after: 360 }, children: [] }),
    stats,
    new Paragraph({ spacing: { before: 480 }, children: [run("Compiled from recorded daily progress entries only. Nothing is added that was not recorded.", { size: 16, italics: true, color: MUTED })] }),
  ];
}

function docxLetter(r: ReportData): Paragraph[] {
  const letter = coverLetterParagraphs(r);
  return [
    new Paragraph({ children: [new PageBreak()] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: ACCENT, space: 6 } }, spacing: { after: 360 }, children: [run("COVER LETTER", { size: 18, bold: true, color: ACCENT })] }),
    new Paragraph({ spacing: { after: 240 }, children: [run(formatReportDay(r.generatedOn), { color: MUTED })] }),
    ...(r.preparedFor ? [new Paragraph({ children: [run("To: ", { bold: true }), run(r.preparedFor)] })] : []),
    new Paragraph({ spacing: { after: 240 }, children: [run("Subject: ", { bold: true }), run(`${reportSubject(r)} (${formatReportDay(r.from)} – ${formatReportDay(r.to)})`)] }),
    new Paragraph({ spacing: { after: 200 }, children: [run(letter.greeting, { size: 22 })] }),
    ...letter.body.map((p) => new Paragraph({ spacing: { after: 200, line: 320 }, children: [run(p, { size: 22 })] })),
    new Paragraph({ spacing: { before: 240 }, children: [run(letter.closing[0], { size: 22 })] }),
    ...letter.closing.slice(1).map((l, i) => new Paragraph({ children: [run(l, { size: 22, bold: i === 0, color: i === 0 ? INK : MUTED })] })),
  ];
}

function docxHeading(text: string, before = 300) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before, after: 140 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: RULE, space: 4 } },
    children: [run(text, { size: 26, bold: true })],
  });
}

function docxSummary(r: ReportData): Array<Paragraph | Table> {
  const out: Array<Paragraph | Table> = [new Paragraph({ children: [new PageBreak()] }), docxHeading("Executive summary", 0)];
  const h = r.highlights;
  out.push(
    new Paragraph({
      spacing: { after: 160 },
      children: [run(`${plural(r.totals.entries, "entry", "entries")} on ${plural(r.totals.activeDays, "day")} · ${h.itemsDone} done · ${h.itemsInProgress} in progress · ${h.itemsPlanned} planned · ${h.bugsFixed} bugs fixed · ${h.features} features`, { color: MUTED })],
    })
  );
  if (h.modules.length) {
    out.push(new Paragraph({ spacing: { before: 120, after: 80 }, children: [run("Modules", { bold: true, color: SAGE })] }));
    for (const m of h.modules) out.push(new Paragraph({ bullet: { level: 0 }, children: [run(`${m.name} — ${plural(m.entries, "entry", "entries")}`)] }));
  }
  if (h.topAccomplishments.length) {
    out.push(new Paragraph({ spacing: { before: 160, after: 80 }, children: [run("Key accomplishments", { bold: true, color: SAGE })] }));
    for (const a of h.topAccomplishments) out.push(new Paragraph({ bullet: { level: 0 }, children: [run(a)] }));
  }
  if (h.technologies.length) out.push(new Paragraph({ spacing: { before: 160 }, children: [run("Technologies: ", { bold: true, color: SAGE }), run(h.technologies.join(", "))] }));
  return out;
}

export async function reportToDocx(r: ReportData): Promise<Buffer> {
  const totalWeight = r.columns.reduce((s, k) => s + COLUMN_WEIGHT[k], 0);
  const width = (k: ReportColumnKey) => Math.round((COLUMN_WEIGHT[k] / totalWeight) * 100);
  const rule = { style: BorderStyle.SINGLE, size: 4, color: RULE };
  const borders = { top: rule, bottom: rule, left: NONE, right: NONE };
  const cell = (lines: string[], key: ReportColumnKey, opts: { header?: boolean; shade?: boolean } = {}) =>
    new TableCell({
      borders,
      width: { size: width(key), type: WidthType.PERCENTAGE },
      margins: { top: 60, bottom: 60, left: 90, right: 90 },
      shading: opts.header ? { type: ShadingType.CLEAR, fill: INK, color: "auto" } : opts.shade ? { type: ShadingType.CLEAR, fill: ZEBRA, color: "auto" } : undefined,
      children: lines.map((line) => new Paragraph({ spacing: { after: 30 }, children: [run(line || " ", { size: opts.header ? 17 : 18, bold: opts.header || key === "date", color: opts.header ? "FFFFFF" : undefined })] })),
    });

  const body: Array<Paragraph | Table> = [...docxCover(r)];
  if (r.coverLetter) body.push(...docxLetter(r));
  body.push(...docxSummary(r));

  if (r.totals.entries === 0) body.push(new Paragraph({ children: [run("No progress was recorded in this period.", { italics: true })] }));
  for (const g of r.groups) {
    body.push(docxHeading(g.label));
    body.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: r.columns.map((k) => cell([reportColumnLabel(k).toUpperCase()], k, { header: true })) }),
          ...g.rows.map((row, ri) => new TableRow({ children: r.columns.map((k) => cell(reportCellLines(row, k, r.columns), k, { shade: ri % 2 === 1 })) })),
        ],
      })
    );
  }

  const multi = r.projectNames.length !== 1;
  const list = (title: string, lines: string[]) => {
    if (!lines.length) return;
    body.push(docxHeading(title));
    for (const line of lines) body.push(new Paragraph({ bullet: { level: 0 }, children: [run(line)] }));
  };
  list("Pending and follow-up items", r.openItems.map((o) => `${formatReportDay(o.date)}${multi ? ` (${o.project})` : ""}: ${o.text}`));
  list("Documents uploaded in this period", r.documents.map((d) => `${d.filename}${multi ? ` (${d.project})` : ""} — ${formatReportDay(d.uploaded)}`));

  const doc = new Document({
    creator: r.preparedBy.name || "WorkVault",
    title: r.title,
    description: `Progress report ${r.from} to ${r.to}`,
    styles: { default: { document: { run: { font: FONT, size: 20, color: INK } } } },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { orientation: r.orientation === "landscape" ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
            margin: { top: 1000, bottom: 900, left: 900, right: 900 },
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({
            children: [
              new Paragraph({
                border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ACCENT, space: 4 } },
                children: [run(`${r.title}`, { size: 16, bold: true, color: MUTED }), run(`    ${formatReportDay(r.from)} – ${formatReportDay(r.to)}`, { size: 16, color: MUTED })],
              }),
            ],
          }),
        },
        footers: {
          first: new Footer({ children: [] }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `Prepared by ${r.preparedBy.name || "WorkVault"}  ·  Page `, font: FONT, size: 16, color: "8A8F86" }),
                  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16, color: "8A8F86" }),
                  new TextRun({ text: " of ", font: FONT, size: 16, color: "8A8F86" }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 16, color: "8A8F86" }),
                ],
              }),
            ],
          }),
        },
        children: body,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

// ─────────────────────────────── PDF ───────────────────────────────

/**
 * pdfkit's built-in Helvetica covers Latin-1 only. Characters outside it (e.g. Urdu script)
 * are replaced so the PDF stays valid; DOCX/CSV/Markdown keep the full text.
 */
export function pdfSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2022/g, "\u00B7")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, "?");
}

const hex = (c: string) => `#${c}`;

export async function reportToPdf(r: ReportData): Promise<Buffer> {
  const PDFDocument = (await import("pdfkit")).default;
  const margin = { top: 62, bottom: 52, left: 42, right: 42 };
  const doc = new PDFDocument({ size: "A4", layout: r.orientation, margins: margin, bufferPages: true, info: { Title: pdfSafe(r.title), Author: pdfSafe(r.preparedBy.name), Creator: "WorkVault" } });
  const parts: Buffer[] = [];
  doc.on("data", (c: Buffer) => parts.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(parts)));
    doc.on("error", reject);
  });

  const W = doc.page.width;
  const H = doc.page.height;
  const left = margin.left;
  const contentWidth = W - margin.left - margin.right;
  const bottom = () => H - margin.bottom;
  const coverPages = new Set<number>([0]);

  // ── Cover ──
  const bandH = H * 0.42;
  doc.rect(0, 0, W, bandH).fill(hex(INK));
  doc.rect(0, bandH, W, 5).fill(hex(ACCENT));
  doc.circle(W - 70, 70, 120).fillOpacity(0.06).fill("#FFFFFF").fillOpacity(1);
  doc.font("Helvetica-Bold").fontSize(9).fillColor(hex(ACCENT)).text("WORKVAULT  \u00B7  PROGRESS REPORT", left + 10, 56, { characterSpacing: 2, lineBreak: false });
  const heroTitle = r.projectNames.length === 1 ? r.projectNames[0] : "All Projects";
  doc.font("Helvetica-Bold").fontSize(34).fillColor("#FFFFFF").text(pdfSafe(heroTitle), left + 10, bandH - 150, { width: contentWidth - 20 });
  doc.font("Helvetica").fontSize(14).fillColor("#E8E4DA").text(pdfSafe(`${formatReportDay(r.from)}  -  ${formatReportDay(r.to)}`), left + 10, doc.y + 8);
  if (r.moduleName) doc.fontSize(11).text(pdfSafe(`Module: ${r.moduleName}`), left + 10, doc.y + 4);

  let y = bandH + 36;
  const factLabelW = 110;
  for (const [k, v] of coverFacts(r)) {
    doc.font("Helvetica-Bold").fontSize(7.5).fillColor(hex(MUTED)).text(k.toUpperCase(), left + 10, y + 2, { width: factLabelW, characterSpacing: 1, lineBreak: false });
    doc.font("Helvetica").fontSize(10.5).fillColor(hex(INK)).text(pdfSafe(v), left + 10 + factLabelW, y, { width: contentWidth - factLabelW - 20 });
    y = Math.max(doc.y, y + 14) + 7;
    doc.moveTo(left + 10, y - 3).lineTo(left + contentWidth - 10, y - 3).lineWidth(0.5).strokeColor(hex(RULE)).stroke();
  }

  const tiles = coverStats(r);
  const gap = 12;
  const tileW = (contentWidth - 20 - gap * (tiles.length - 1)) / tiles.length;
  const tileY = Math.min(y + 22, H - 150);
  tiles.forEach(([value, label], i) => {
    const x = left + 10 + i * (tileW + gap);
    doc.rect(x, tileY, tileW, 62).fill(hex(TINT));
    doc.rect(x, tileY, tileW, 3).fill(hex(ACCENT));
    doc.font("Helvetica-Bold").fontSize(22).fillColor(hex(ACCENT)).text(value, x + 12, tileY + 12, { width: tileW - 24, lineBreak: false });
    doc.font("Helvetica-Bold").fontSize(7).fillColor(hex(MUTED)).text(label.toUpperCase(), x + 12, tileY + 42, { width: tileW - 24, characterSpacing: 1, lineBreak: false });
  });
  doc.page.margins.bottom = 0;
  doc.font("Helvetica-Oblique").fontSize(7.5).fillColor(hex(MUTED)).text("Compiled from recorded daily progress entries only. Nothing is added that was not recorded.", left + 10, H - 46, { width: contentWidth - 20, lineBreak: false });
  doc.page.margins.bottom = margin.bottom;

  // ── Cover letter ──
  if (r.coverLetter) {
    doc.addPage();
    coverPages.add(doc.bufferedPageRange().count - 1);
    const letter = coverLetterParagraphs(r);
    const lw = Math.min(contentWidth, 470);
    const lx = left + (contentWidth - lw) / 2;
    doc.rect(lx, 70, 40, 3).fill(hex(ACCENT));
    doc.font("Helvetica-Bold").fontSize(9).fillColor(hex(ACCENT)).text("COVER LETTER", lx, 82, { characterSpacing: 2 });
    doc.moveDown(1.6).font("Helvetica").fontSize(10).fillColor(hex(MUTED)).text(formatReportDay(r.generatedOn), lx);
    doc.moveDown(0.8).fillColor(hex(INK));
    if (r.preparedFor) doc.font("Helvetica-Bold").text("To: ", lx, doc.y, { continued: true }).font("Helvetica").text(pdfSafe(r.preparedFor));
    doc.font("Helvetica-Bold").text("Subject: ", lx, doc.y, { continued: true }).font("Helvetica").text(pdfSafe(`${reportSubject(r)} (${formatReportDay(r.from)} - ${formatReportDay(r.to)})`), { width: lw });
    doc.moveDown(1.2).fontSize(11).text(pdfSafe(letter.greeting), lx, doc.y, { width: lw });
    for (const p of letter.body) doc.moveDown(0.7).text(pdfSafe(p), lx, doc.y, { width: lw, lineGap: 3, align: "justify" });
    doc.moveDown(1.4).text(letter.closing[0], lx);
    doc.moveDown(1.6).font("Helvetica-Bold").text(pdfSafe(letter.closing[1] ?? ""), lx);
    if (letter.closing[2]) doc.font("Helvetica").fontSize(9.5).fillColor(hex(MUTED)).text(pdfSafe(letter.closing[2]), lx);
  }

  // ── Executive summary ──
  doc.addPage();
  const heading = (text: string, space = 0.9) => {
    if (doc.y + 70 > bottom()) doc.addPage();
    doc.moveDown(space);
    const hy = doc.y;
    doc.rect(left, hy + 1, 3, 13).fill(hex(ACCENT));
    doc.font("Helvetica-Bold").fontSize(12.5).fillColor(hex(INK)).text(pdfSafe(text), left + 10, hy);
    doc.moveDown(0.45);
  };
  const h = r.highlights;
  heading("Executive summary", 0);
  doc.font("Helvetica").fontSize(9.5).fillColor(hex(MUTED)).text(pdfSafe(`${plural(r.totals.entries, "entry", "entries")} on ${plural(r.totals.activeDays, "day")}  \u00B7  ${h.itemsDone} done  \u00B7  ${h.itemsInProgress} in progress  \u00B7  ${h.itemsPlanned} planned  \u00B7  ${h.bugsFixed} bugs fixed  \u00B7  ${h.features} features`), left);

  if (h.modules.length) {
    heading("Work by module", 0.9);
    const max = Math.max(...h.modules.map((m) => m.entries));
    const labelW = 150;
    const barMax = Math.min(contentWidth - labelW - 60, 380);
    for (const m of h.modules.slice(0, 12)) {
      if (doc.y + 18 > bottom()) doc.addPage();
      const by = doc.y;
      doc.font("Helvetica").fontSize(9).fillColor(hex(INK)).text(pdfSafe(m.name), left, by + 1, { width: labelW - 8, lineBreak: false, ellipsis: true });
      doc.rect(left + labelW, by, barMax, 11).fill(hex(ZEBRA));
      doc.rect(left + labelW, by, Math.max(4, (m.entries / max) * barMax), 11).fill(hex(SAGE));
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor(hex(MUTED)).text(String(m.entries), left + labelW + barMax + 8, by + 1, { lineBreak: false });
      doc.x = left;
      doc.y = by + 17;
    }
  }
  if (h.topAccomplishments.length) {
    heading("Key accomplishments", 0.9);
    doc.font("Helvetica").fontSize(9.5).fillColor(hex(INK));
    for (const a of h.topAccomplishments) {
      if (doc.y + 16 > bottom()) doc.addPage();
      doc.text(`\u00B7  ${pdfSafe(a)}`, left + 4, doc.y, { width: contentWidth - 4, lineGap: 1.5 });
    }
  }
  if (h.technologies.length) {
    heading("Technologies", 0.9);
    doc.font("Helvetica").fontSize(9.5).fillColor(hex(INK)).text(pdfSafe(h.technologies.join("   \u00B7   ")), left, doc.y, { width: contentWidth });
  }

  // ── Tables ──
  const totalWeight = r.columns.reduce((s, k) => s + COLUMN_WEIGHT[k], 0);
  const widths = r.columns.map((k) => (COLUMN_WEIGHT[k] / totalWeight) * contentWidth);
  const pad = 5;
  const size = r.columns.length > 6 || r.orientation === "portrait" ? 7.8 : 8.5;
  const headCells = r.columns.map((k) => reportColumnLabel(k).toUpperCase());

  const drawRow = (cells: string[], header: boolean, shade: boolean) => {
    doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(header ? 7 : size);
    const safe = cells.map((c) => pdfSafe(c || " "));
    const rowH = Math.max(...safe.map((c, i) => doc.heightOfString(c, { width: widths[i] - pad * 2 }))) + pad * 2;
    if (doc.y + rowH > bottom()) {
      doc.addPage();
      if (!header) drawRow(headCells, true, false);
      doc.font("Helvetica").fontSize(size);
    }
    const ry = doc.y;
    let x = left;
    if (header) doc.rect(left, ry, contentWidth, rowH).fill(hex(INK));
    else if (shade) doc.rect(left, ry, contentWidth, rowH).fill(hex(ZEBRA));
    safe.forEach((c, i) => {
      doc.font(header || r.columns[i] === "date" ? "Helvetica-Bold" : "Helvetica").fontSize(header ? 7 : size);
      doc.fillColor(header ? "#FFFFFF" : r.columns[i] === "module" ? hex(SAGE) : hex(INK)).text(c, x + pad, ry + pad, { width: widths[i] - pad * 2, characterSpacing: header ? 0.6 : 0 });
      x += widths[i];
    });
    doc.moveTo(left, ry + rowH).lineTo(left + contentWidth, ry + rowH).lineWidth(0.4).strokeColor(hex(RULE)).stroke();
    doc.x = left;
    doc.y = ry + rowH;
  };

  if (r.totals.entries === 0) {
    heading("Progress", 1.2);
    doc.font("Helvetica-Oblique").fontSize(10).fillColor(hex(MUTED)).text("No progress was recorded in this period.", left);
  }
  for (const g of r.groups) {
    heading(g.label, 1.2);
    drawRow(headCells, true, false);
    g.rows.forEach((row, i) => drawRow(r.columns.map((k) => reportCellLines(row, k, r.columns).join("\n")), false, i % 2 === 1));
  }

  const multi = r.projectNames.length !== 1;
  const list = (title: string, lines: string[]) => {
    if (!lines.length) return;
    heading(title, 1.2);
    doc.font("Helvetica").fontSize(9).fillColor(hex(INK));
    for (const line of lines) {
      if (doc.y + 16 > bottom()) doc.addPage();
      doc.text(`\u00B7  ${pdfSafe(line)}`, left + 4, doc.y, { width: contentWidth - 4, lineGap: 1.5 });
    }
  };
  list("Pending and follow-up items", r.openItems.map((o) => `${formatReportDay(o.date)}${multi ? ` (${o.project})` : ""}: ${o.text}`));
  list("Documents uploaded in this period", r.documents.map((d) => `${d.filename}${multi ? ` (${d.project})` : ""} - ${formatReportDay(d.uploaded)}`));

  // ── Running header and footer on every page but the cover/letter ──
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    // Writing inside the margins would otherwise make pdfkit start a new page.
    doc.page.margins.bottom = 0;
    doc.page.margins.top = 0;
    if (!coverPages.has(i)) {
      doc.font("Helvetica-Bold").fontSize(7.5).fillColor(hex(MUTED)).text(pdfSafe(r.title), left, 28, { width: contentWidth * 0.65, lineBreak: false, ellipsis: true });
      doc.font("Helvetica").fontSize(7.5).text(pdfSafe(`${formatReportDay(r.from)} - ${formatReportDay(r.to)}`), left, 28, { width: contentWidth, align: "right", lineBreak: false });
      doc.moveTo(left, 42).lineTo(left + contentWidth, 42).lineWidth(0.8).strokeColor(hex(ACCENT)).stroke();
    }
    doc.font("Helvetica").fontSize(7.5).fillColor("#8A8F86");
    doc.text(pdfSafe(`Prepared by ${r.preparedBy.name || "WorkVault"}`), left, H - 30, { width: contentWidth / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, left, H - 30, { width: contentWidth, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}

export async function renderReport(r: ReportData, format: ReportFormat): Promise<Buffer | string> {
  switch (format) {
    case "pdf":
      return reportToPdf(r);
    case "docx":
      return reportToDocx(r);
    case "csv":
      return reportToCsv(r);
    case "md":
      return reportToMarkdown(r);
  }
}
