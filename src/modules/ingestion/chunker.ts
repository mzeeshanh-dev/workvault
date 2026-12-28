import type { TextSegment } from "@/modules/ingestion/extractors/extractor.types";

export const MAX_CHUNK_CHARS = 1800;
/** Total text kept per file; the rest is dropped and the file is flagged `truncated`. */
export const MAX_EXTRACTED_CHARS = 400_000;

export interface Chunk extends TextSegment {
  ordinal: number;
}

/** Splits text at paragraph, then sentence, then word boundaries into pieces of at most `max` chars. */
export function splitText(text: string, max = MAX_CHUNK_CHARS): string[] {
  if (text.length <= max) return [text];
  const pieces: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(window.lastIndexOf("\n\n"), window.lastIndexOf("\n"), window.lastIndexOf(". "), window.lastIndexOf(" "));
    const at = cut > max * 0.5 ? cut + 1 : max;
    pieces.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) pieces.push(rest);
  return pieces.filter(Boolean);
}

/**
 * Turns located segments into bounded chunks. Each chunk keeps its segment's location; a long
 * segment becomes several chunks labelled "(part n)". Stops at MAX_EXTRACTED_CHARS.
 */
export function chunkSegments(segments: TextSegment[], maxTotal = MAX_EXTRACTED_CHARS): { chunks: Chunk[]; truncated: boolean; charCount: number } {
  const chunks: Chunk[] = [];
  let total = 0;
  for (const segment of segments) {
    const parts = splitText(segment.text);
    for (let i = 0; i < parts.length; i++) {
      if (total + parts[i].length > maxTotal) return { chunks, truncated: true, charCount: total };
      total += parts[i].length;
      chunks.push({
        ordinal: chunks.length,
        text: parts[i],
        location: parts.length > 1 ? { ...segment.location, label: `${segment.location.label} (part ${i + 1})` } : segment.location,
      });
    }
  }
  return { chunks, truncated: false, charCount: total };
}
