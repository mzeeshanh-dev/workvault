import { describe, it, expect } from "vitest";
import { decodeUtf8Text, extensionOf, fileTypeFor, inspectZip, matchesSignature } from "@/modules/ingestion/file-types";
import { chunkSegments, splitText } from "@/modules/ingestion/chunker";
import { PdfExtractor } from "@/modules/ingestion/extractors/pdf.extractor";
import { DocxExtractor, htmlToSections } from "@/modules/ingestion/extractors/docx.extractor";
import { XlsxExtractor, columnIndex } from "@/modules/ingestion/extractors/xlsx.extractor";
import { CsvExtractor, MarkdownExtractor, PlainTextExtractor, markdownToSections } from "@/modules/ingestion/extractors/text.extractor";
import { parseCsv, rowsToSegments } from "@/modules/ingestion/extractors/tabular";
import { ExtractionError } from "@/modules/ingestion/extractors/extractor.types";
import { batchChunks, enforceProvenance, knowledgeOutputSchema } from "@/modules/ingestion/knowledge-extractor";
import { parseJsonOutput } from "@/lib/ai/json-output";
import { makeDocx, makePdf, makeXlsx, makeZipBomb } from "../helpers/sample-files";

describe("File type detection (extension claim + byte verification)", () => {
  it("derives types from the extension only", () => {
    expect(extensionOf("Greenbot_Backend.PDF")).toBe("pdf");
    expect(extensionOf("noextension")).toBe("");
    expect(fileTypeFor("notes.markdown")?.kind).toBe("md");
    expect(fileTypeFor("macro.xlsm")).toBeNull();
    expect(fileTypeFor("legacy.doc")).toBeNull();
    expect(fileTypeFor("photo.jpeg")?.extractable).toBe(false);
  });

  it("verifies signatures and rejects disguised files", async () => {
    expect(matchesSignature("pdf", await makePdf(["hello"]))).toBe(true);
    expect(matchesSignature("pdf", Buffer.from("MZ\x90\x00 this is an exe"))).toBe(false);
    expect(matchesSignature("docx", await makeDocx())).toBe(true);
    expect(matchesSignature("docx", Buffer.from("%PDF-1.4"))).toBe(false);
    expect(matchesSignature("png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe(true);
    expect(matchesSignature("txt", Buffer.from("plain text ✓ Roman Urdu: aaj kaam kia"))).toBe(true);
    expect(matchesSignature("csv", Buffer.from([0x00, 0x01, 0x02]))).toBe(false);
  });

  it("decodes strict UTF-8 and strips a BOM", () => {
    expect(decodeUtf8Text(Buffer.from("\uFEFFہیلو"))).toBe("ہیلو");
    expect(decodeUtf8Text(Buffer.from([0xc3, 0x28]))).toBeNull();
  });

  it("rejects ZIP bombs from the central directory without decompressing", async () => {
    const bomb = await makeZipBomb();
    expect(() => inspectZip(bomb)).toThrow(/ratio|size/);
    expect(() => inspectZip(Buffer.from("not a zip at all, definitely not"))).toThrow(/ZIP/);
    expect(inspectZip(await makeDocx()).entries).toContain("word/document.xml");
  });
});

describe("Extractors keep source locations", () => {
  it("PDF: one segment per page with page numbers", async () => {
    const pdf = await makePdf(["Overview of Greenbot.", "Seller-specific API credentials are isolated during product synchronization."]);
    const result = await new PdfExtractor().extract(pdf);
    expect(result.pageCount).toBe(2);
    expect(result.segments[1].location).toMatchObject({ label: "Page 2", page: 2 });
    expect(result.segments[1].text).toContain("Seller-specific API credentials");
  });

  it("PDF without a text layer (scanned) yields no segments", async () => {
    const result = await new PdfExtractor().extract(await makePdf(["", ""]));
    expect(result.pageCount).toBe(2);
    expect(result.segments).toHaveLength(0);
  });

  it("PDF that is corrupt raises a readable extraction error", async () => {
    await expect(new PdfExtractor().extract(Buffer.from("%PDF-1.7\n garbage garbage"))).rejects.toBeInstanceOf(ExtractionError);
  });

  it("DOCX: sections by heading, tables as rows", async () => {
    const { segments } = await new DocxExtractor().extract(await makeDocx());
    const auth = segments.find((s) => s.location.section === "Authentication");
    const db = segments.find((s) => s.location.section === "Database");
    expect(auth?.text).toContain("Seller-specific API credentials");
    expect(db?.text).toContain("apiKey | string");
  });

  it("DOCX: malformed archives and ZIP bombs are refused", async () => {
    await expect(new DocxExtractor().extract(await makeZipBomb())).rejects.toThrow(/not safe/);
    await expect(new DocxExtractor().extract(await makeXlsx())).rejects.toThrow(/not a Word/);
  });

  it("XLSX: sheet + row ranges, shared/inline strings, cached formula values (never evaluated)", async () => {
    const { segments } = await new XlsxExtractor().extract(await makeXlsx());
    expect(segments).toHaveLength(1);
    expect(segments[0].location).toMatchObject({ sheet: "Products", rowStart: 2, rowEnd: 3, label: "Sheet Products, rows 2–3" });
    expect(segments[0].text).toBe("SKU | Stock\nGB-100 & co | 42\nGB-200 | 7");
    expect(columnIndex("A1")).toBe(1);
    expect(columnIndex("AB7")).toBe(28);
  });

  it("CSV: quoted fields and row ranges", async () => {
    expect(parseCsv('a,"b, c","d ""q"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'd "q"'],
      ["1", "2", "3"],
    ]);
    const { segments } = await new CsvExtractor().extract(Buffer.from("api,method\n/products,GET\n/inventory,PATCH\n"));
    expect(segments[0]).toMatchObject({ location: { label: "rows 2–3" } });
    expect(rowsToSegments([{ row: 1, cells: ["", ""] }])).toEqual([]);
  });

  it("Markdown: sections by heading, ignoring # inside code fences", async () => {
    const md = "# Auth\nJWT with refresh tokens.\n```\n# not a heading\n```\n## Seller sync\nCredentials per seller.";
    const sections = markdownToSections(md);
    expect(sections.map((s) => s.location.label)).toEqual(["Section: Auth", "Section: Seller sync"]);
    expect(sections[0].text).toContain("# not a heading");
    expect((await new MarkdownExtractor().extract(Buffer.from(md))).segments).toHaveLength(2);
  });

  it("Plain text: paragraph ranges; invalid UTF-8 is a signature mismatch", async () => {
    const { segments } = await new PlainTextExtractor().extract(Buffer.from("First para.\n\nSecond para."));
    expect(segments[0].location.label).toBe("Paragraphs 1–2");
    await expect(new PlainTextExtractor().extract(Buffer.from([0xff, 0xfe, 0x00]))).rejects.toThrow(/UTF-8/);
  });

  it("HTML sections tolerate entities and empty blocks", () => {
    expect(htmlToSections("<p></p><h2>A &amp; B</h2><p>x &lt; y</p>")).toEqual([{ text: "x < y", location: { label: "Section: A & B", section: "A & B" } }]);
  });
});

describe("Chunking", () => {
  it("splits long text at boundaries and labels parts", () => {
    const long = Array.from({ length: 200 }, (_, i) => `Sentence ${i} about the inventory API.`).join(" ");
    expect(splitText(long, 500).every((p) => p.length <= 500)).toBe(true);
    const { chunks, truncated } = chunkSegments([{ text: long, location: { label: "Page 3", page: 3 } }]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1].location.label).toBe("Page 3 (part 2)");
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
    expect(truncated).toBe(false);
  });

  it("stops at the total limit and flags truncation", () => {
    const { truncated, charCount } = chunkSegments([{ text: "x".repeat(5000), location: { label: "A" } }, { text: "y".repeat(5000), location: { label: "B" } }], 6000);
    expect(truncated).toBe(true);
    expect(charCount).toBeLessThanOrEqual(6000);
  });
});

describe("Knowledge provenance rules", () => {
  const chunk = { ordinal: 0, text: "The system will support multiple authentication providers. Seller credential isolation was completed in v2.", location: { label: "Page 12", page: 12 } };

  it("keeps verbatim excerpts and the chunk location", () => {
    const k = enforceProvenance({ type: "implemented", statement: "Seller credential isolation was completed.", chunk: "C1", excerpt: "Seller credential isolation was completed in v2.", verification: "documented_claim", confidence: 0.9, topics: ["credentials"] }, chunk);
    expect(k).toMatchObject({ type: "implemented", verification: "documented_claim", location: { label: "Page 12" }, confidence: 0.9 });
  });

  it("never lets planned work become implemented work", () => {
    const k = enforceProvenance({ type: "implemented", statement: "Supports multiple auth providers.", chunk: "C1", excerpt: "will support multiple authentication providers", verification: "intent", confidence: 0.8, topics: [] }, chunk);
    expect(k.type).toBe("planned");
    const unsure = enforceProvenance({ type: "implemented", statement: "Supports multiple auth providers.", chunk: "C1", excerpt: "", verification: "stated", confidence: 0.8, topics: [] }, chunk);
    expect(unsure.verification).toBe("uncertain");
  });

  it("drops excerpts that do not appear in the source and lowers confidence", () => {
    const k = enforceProvenance({ type: "database", statement: "Uses PostgreSQL.", chunk: "C1", excerpt: "We migrated to PostgreSQL", verification: "stated", confidence: 0.95, topics: [] }, chunk);
    expect(k.excerpt).toBe("");
    expect(k.confidence).toBeLessThanOrEqual(0.4);
  });

  it("tolerates partially invalid model output and bounds batches", () => {
    const parsed = parseJsonOutput(
      JSON.stringify({ items: [{ type: "api", statement: "GET /products lists products.", chunk: "C1", excerpt: "x", verification: "stated", confidence: 2, topics: ["api"] }, { type: "nonsense", statement: "bad" }, "junk"] }),
      knowledgeOutputSchema
    );
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.items[0].confidence).toBe(0.5);
    const chunks = Array.from({ length: 30 }, (_, i) => ({ ordinal: i, text: "z".repeat(1000), location: { label: `P${i}` } }));
    const { batches, skipped } = batchChunks(chunks, 3000, 2);
    expect(batches).toHaveLength(2);
    expect(batches[0]).toHaveLength(3);
    expect(skipped).toBe(24);
  });
});
