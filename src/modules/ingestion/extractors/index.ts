import type { FileKind } from "@/modules/ingestion/file-types";
import type { ContentExtractor } from "@/modules/ingestion/extractors/extractor.types";
import { PdfExtractor } from "@/modules/ingestion/extractors/pdf.extractor";
import { DocxExtractor } from "@/modules/ingestion/extractors/docx.extractor";
import { XlsxExtractor } from "@/modules/ingestion/extractors/xlsx.extractor";
import { CsvExtractor, MarkdownExtractor, PlainTextExtractor } from "@/modules/ingestion/extractors/text.extractor";

export * from "@/modules/ingestion/extractors/extractor.types";

/** Picks the extractor for a file kind; formats without one are stored but not indexed. */
export class ExtractorRegistry {
  private readonly byKind = new Map<FileKind, ContentExtractor>();

  constructor(extractors: ContentExtractor[]) {
    for (const extractor of extractors) for (const kind of extractor.kinds) this.byKind.set(kind, extractor);
  }

  get(kind: FileKind): ContentExtractor | undefined {
    return this.byKind.get(kind);
  }
}

export const extractorRegistry = new ExtractorRegistry([
  new PdfExtractor(),
  new DocxExtractor(),
  new XlsxExtractor(),
  new CsvExtractor(),
  new MarkdownExtractor(),
  new PlainTextExtractor(),
]);
