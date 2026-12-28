import JSZip from "jszip";
import { Document as DocxDocument, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow } from "docx";

/** A real PDF generated with pdfkit; one string per page. */
export async function makePdf(pages: string[]): Promise<Buffer> {
  const PDFDocument = (await import("pdfkit")).default;
  const doc = new PDFDocument({ size: "A4" });
  const parts: Buffer[] = [];
  doc.on("data", (c: Buffer) => parts.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(parts))));
  pages.forEach((text, i) => {
    if (i > 0) doc.addPage();
    if (text) doc.fontSize(12).text(text);
    else doc.rect(50, 50, 200, 200).fill("#888888"); // a page with graphics only, like a scan
  });
  doc.end();
  return done;
}

/** A real .docx with headings, paragraphs and a table. */
export async function makeDocx(): Promise<Buffer> {
  const doc = new DocxDocument({
    sections: [
      {
        children: [
          new Paragraph({ heading: HeadingLevel.HEADING_1, text: "Authentication" }),
          new Paragraph({ text: "Seller-specific API credentials are isolated during product synchronization." }),
          new Paragraph({ heading: HeadingLevel.HEADING_2, text: "Database" }),
          new Paragraph({ text: "The sellers collection stores encrypted credentials." }),
          new Table({
            rows: [
              new TableRow({ children: [new TableCell({ children: [new Paragraph("Field")] }), new TableCell({ children: [new Paragraph("Type")] })] }),
              new TableRow({ children: [new TableCell({ children: [new Paragraph("apiKey")] }), new TableCell({ children: [new Paragraph("string")] })] }),
            ],
          }),
        ],
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** A minimal but valid .xlsx (shared strings, inline string, number, formula with cached value). */
export async function makeXlsx(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`);
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Products" sheetId="1" r:id="rId1"/></sheets></workbook>`
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
  );
  zip.file("xl/sharedStrings.xml", `<?xml version="1.0"?><sst><si><t>SKU</t></si><si><t>Stock</t></si><si><t>GB-100 &amp; co</t></si></sst>`);
  zip.file(
    "xl/worksheets/sheet1.xml",
    `<?xml version="1.0"?><worksheet><sheetData>` +
      `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>` +
      `<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><f>SUM(1,1)</f><v>42</v></c></row>` +
      `<row r="3"><c r="A3" t="inlineStr"><is><t>GB-200</t></is></c><c r="B3"><v>7</v></c></row>` +
      `</sheetData></worksheet>`
  );
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** A ZIP that expands far beyond its size (ZIP-bomb shape). */
export async function makeZipBomb(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file("word/document.xml", "0".repeat(20 * 1024 * 1024));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}
