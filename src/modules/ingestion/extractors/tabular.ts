import type { TextSegment } from "@/modules/ingestion/extractors/extractor.types";

export const ROWS_PER_SEGMENT = 30;
export const MAX_TABLE_ROWS = 20_000;
export const MAX_TABLE_COLUMNS = 60;

/**
 * Groups table rows into segments of ROWS_PER_SEGMENT, repeating the header row in each so a
 * segment can be understood on its own. `rowNumbers` are the 1-based rows in the source.
 */
export function rowsToSegments(rows: Array<{ row: number; cells: string[] }>, sheet?: string): TextSegment[] {
  const data = rows.filter((r) => r.cells.some((c) => c.trim()));
  if (data.length === 0) return [];
  const [header, ...body] = data;
  const headerLine = header.cells.join(" | ");
  const segments: TextSegment[] = [];
  const prefix = sheet ? `Sheet ${sheet}, ` : "";

  if (body.length === 0) {
    return [{ text: headerLine, location: { label: `${prefix}row ${header.row}`, sheet, rowStart: header.row, rowEnd: header.row } }];
  }
  for (let i = 0; i < body.length; i += ROWS_PER_SEGMENT) {
    const slice = body.slice(i, i + ROWS_PER_SEGMENT);
    const first = slice[0].row;
    const last = slice[slice.length - 1].row;
    segments.push({
      text: [headerLine, ...slice.map((r) => r.cells.join(" | "))].join("\n"),
      location: { label: `${prefix}rows ${first}–${last}`, sheet, rowStart: first, rowEnd: last },
    });
  }
  return segments;
}

/** RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). Bounded by MAX_TABLE_ROWS. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row.slice(0, MAX_TABLE_COLUMNS));
      row = [];
      field = "";
      if (rows.length >= MAX_TABLE_ROWS) return rows;
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row.slice(0, MAX_TABLE_COLUMNS));
  }
  return rows;
}
