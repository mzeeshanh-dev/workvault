import "server-only";
import { ContentExtractor, ExtractionError, ExtractionResult, normalizeText } from "@/modules/ingestion/extractors/extractor.types";

export const MAX_PDF_PAGES = 500;

/** Text layer of each PDF page (via pdf.js through `unpdf`, which runs in serverless Node). */
export class PdfExtractor implements ContentExtractor {
  readonly kinds = ["pdf"] as const;

  async extract(buffer: Buffer): Promise<ExtractionResult> {
    const { getDocumentProxy, extractText } = await import("unpdf");
    let pdf: Awaited<ReturnType<typeof getDocumentProxy>>;
    try {
      // Text extraction only: no font loading, no rendering (pdf.js 5 never evaluates code from the file).
      pdf = await getDocumentProxy(new Uint8Array(buffer), { useSystemFonts: false, disableFontFace: true });
    } catch (err) {
      const message = (err as Error)?.message ?? "";
      if (/password/i.test(message)) throw new ExtractionError("This PDF is password-protected.", "PDF_ENCRYPTED");
      throw new ExtractionError("This PDF could not be read (it may be corrupt).", "PDF_INVALID");
    }
    try {
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new ExtractionError(`PDFs are limited to ${MAX_PDF_PAGES} pages for text extraction.`, "PDF_TOO_MANY_PAGES");
      }
      const { totalPages, text } = await extractText(pdf, { mergePages: false });
      const pages = Array.isArray(text) ? text : [text];
      return {
        pageCount: totalPages,
        segments: pages
          .map((pageText, i) => ({ text: normalizeText(pageText), location: { label: `Page ${i + 1}`, page: i + 1 } }))
          .filter((s) => s.text.length > 0),
      };
    } finally {
      await pdf.cleanup().catch(() => undefined);
    }
  }
}
