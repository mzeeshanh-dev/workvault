import "server-only";
import { inspectZip } from "@/modules/ingestion/file-types";
import {
  ContentExtractor,
  ExtractionError,
  ExtractionResult,
  TextSegment,
  normalizeText,
  stripTags,
} from "@/modules/ingestion/extractors/extractor.types";

const BLOCK = /<(h[1-6]|p|li|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi;

/**
 * Converts mammoth's HTML into one segment per heading section, so each piece of text keeps
 * the heading it was written under ("Section: Authentication"). Table rows become "a | b | c".
 */
export function htmlToSections(html: string): TextSegment[] {
  const sections: TextSegment[] = [];
  let heading = "";
  let lines: string[] = [];
  const flush = () => {
    const text = normalizeText(lines.join("\n"));
    if (text) sections.push({ text, location: heading ? { label: `Section: ${heading}`, section: heading } : { label: "Introduction" } });
    lines = [];
  };
  for (const match of html.matchAll(BLOCK)) {
    const tag = match[1].toLowerCase();
    if (tag.startsWith("h")) {
      flush();
      heading = normalizeText(stripTags(match[2])).slice(0, 200);
      continue;
    }
    if (tag === "tr") {
      const cells = Array.from(match[2].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi), (c) => normalizeText(stripTags(c[1])));
      if (cells.some(Boolean)) lines.push(cells.join(" | "));
      continue;
    }
    const text = stripTags(match[2]).trim();
    if (text) lines.push(tag === "li" ? `- ${text}` : text);
  }
  flush();
  return sections;
}

/** Word documents via mammoth. Macros, embedded objects and images are ignored, never run. */
export class DocxExtractor implements ContentExtractor {
  readonly kinds = ["docx"] as const;

  async extract(buffer: Buffer): Promise<ExtractionResult> {
    let entries: string[];
    try {
      entries = inspectZip(buffer).entries;
    } catch (err) {
      throw new ExtractionError(`This Word file is not safe to open: ${(err as Error).message}.`, "UNSAFE_ARCHIVE");
    }
    if (!entries.includes("word/document.xml")) throw new ExtractionError("This file is not a Word (.docx) document.", "SIGNATURE_MISMATCH");

    const mammoth = (await import("mammoth")).default;
    try {
      const { value } = await mammoth.convertToHtml(
        { buffer },
        // Images are dropped: no image data is decoded or embedded.
        { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) }
      );
      return { segments: htmlToSections(value) };
    } catch {
      throw new ExtractionError("This Word document could not be read (it may be corrupt).", "DOCX_INVALID");
    }
  }
}
