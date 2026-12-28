import { decodeUtf8Text } from "@/modules/ingestion/file-types";
import { ContentExtractor, ExtractionError, ExtractionResult, TextSegment, normalizeText } from "@/modules/ingestion/extractors/extractor.types";
import { parseCsv, rowsToSegments } from "@/modules/ingestion/extractors/tabular";

function decode(buffer: Buffer): string {
  const text = decodeUtf8Text(buffer);
  if (text === null) throw new ExtractionError("The file is not valid UTF-8 text.", "SIGNATURE_MISMATCH");
  return text;
}

/** Markdown: one segment per heading section ("Section: Authentication"). */
export function markdownToSections(text: string): TextSegment[] {
  const sections: TextSegment[] = [];
  let heading = "";
  let lines: string[] = [];
  let inFence = false;
  const flush = () => {
    const body = normalizeText(lines.join("\n"));
    if (body) sections.push({ text: body, location: heading ? { label: `Section: ${heading}`, section: heading } : { label: "Introduction" } });
    lines = [];
  };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const h = !inFence && /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      heading = h[1].slice(0, 200);
    } else lines.push(line);
  }
  flush();
  return sections;
}

/** Plain text: paragraphs grouped into segments labelled by paragraph range. */
export function plainTextToSegments(text: string): TextSegment[] {
  const paragraphs = normalizeText(text).split(/\n\s*\n/).filter((p) => p.trim());
  const segments: TextSegment[] = [];
  let buffer: string[] = [];
  let start = 1;
  paragraphs.forEach((p, i) => {
    buffer.push(p);
    if (buffer.join("\n\n").length > 1500 || i === paragraphs.length - 1) {
      const end = i + 1;
      segments.push({ text: buffer.join("\n\n"), location: { label: start === end ? `Paragraph ${start}` : `Paragraphs ${start}–${end}` } });
      buffer = [];
      start = end + 1;
    }
  });
  return segments;
}

export class PlainTextExtractor implements ContentExtractor {
  readonly kinds = ["txt", "json"] as const;
  async extract(buffer: Buffer): Promise<ExtractionResult> {
    return { segments: plainTextToSegments(decode(buffer)) };
  }
}

export class MarkdownExtractor implements ContentExtractor {
  readonly kinds = ["md"] as const;
  async extract(buffer: Buffer): Promise<ExtractionResult> {
    return { segments: markdownToSections(decode(buffer)) };
  }
}

export class CsvExtractor implements ContentExtractor {
  readonly kinds = ["csv"] as const;
  async extract(buffer: Buffer): Promise<ExtractionResult> {
    const rows = parseCsv(decode(buffer)).map((cells, i) => ({ row: i + 1, cells: cells.map((c) => c.trim()) }));
    return { segments: rowsToSegments(rows) };
  }
}
