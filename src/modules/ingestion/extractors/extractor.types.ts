import type { ISourceLocation } from "@/infrastructure/database/models/DocumentChunk";
import type { FileKind } from "@/modules/ingestion/file-types";

/** A piece of text with the place in the source file it came from. */
export interface TextSegment {
  text: string;
  location: ISourceLocation;
}

export interface ExtractionResult {
  segments: TextSegment[];
  pageCount?: number;
}

/** Thrown for files that are corrupt or unsafe to parse; the message is shown to the user. */
export class ExtractionError extends Error {
  constructor(message: string, public readonly code: string = "EXTRACTION_FAILED") {
    super(message);
    this.name = "ExtractionError";
  }
}

/** Parses one family of formats into located text segments. Never executes embedded content. */
export interface ContentExtractor {
  readonly kinds: readonly FileKind[];
  extract(buffer: Buffer): Promise<ExtractionResult>;
}

/** Collapses runs of whitespace while keeping paragraph breaks. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Decodes the XML/HTML entities produced by Office files and mammoth. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
}
