import "server-only";
import JSZip from "jszip";
import { inspectZip } from "@/modules/ingestion/file-types";
import { ContentExtractor, ExtractionError, ExtractionResult, TextSegment, decodeEntities } from "@/modules/ingestion/extractors/extractor.types";
import { MAX_TABLE_COLUMNS, MAX_TABLE_ROWS, rowsToSegments } from "@/modules/ingestion/extractors/tabular";

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1];

/** Column letters of a cell reference ("BC12" → 54, 1-based). */
export function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  return letters.split("").reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}

function textOf(xml: string): string {
  return decodeEntities(Array.from(xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (m) => m[1]).join(""));
}

/**
 * Reads sheet values straight from the XLSX XML. Formulas are never evaluated: only the
 * value Excel cached when the file was saved is used. Macros (xlsm) are not accepted.
 */
export class XlsxExtractor implements ContentExtractor {
  readonly kinds = ["xlsx"] as const;

  async extract(buffer: Buffer): Promise<ExtractionResult> {
    let entries: string[];
    try {
      entries = inspectZip(buffer).entries;
    } catch (err) {
      throw new ExtractionError(`This spreadsheet is not safe to open: ${(err as Error).message}.`, "UNSAFE_ARCHIVE");
    }
    if (!entries.includes("xl/workbook.xml")) throw new ExtractionError("This file is not an Excel (.xlsx) workbook.", "SIGNATURE_MISMATCH");

    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new ExtractionError("This spreadsheet could not be read (it may be corrupt).", "XLSX_INVALID");
    }
    const read = async (path: string) => (await zip.file(path)?.async("string")) ?? "";

    const [workbook, rels, sharedXml] = await Promise.all([read("xl/workbook.xml"), read("xl/_rels/workbook.xml.rels"), read("xl/sharedStrings.xml")]);
    const shared = Array.from(sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g), (m) => textOf(m[1]));
    const targets = new Map(
      Array.from(rels.matchAll(/<Relationship\b[^>]*>/g), (m) => [attr(m[0], "Id") ?? "", (attr(m[0], "Target") ?? "").replace(/^\/?xl\//, "")])
    );
    const sheets = Array.from(workbook.matchAll(/<sheet\b[^>]*\/?>/g), (m) => ({
      name: decodeEntities(attr(m[0], "name") ?? "Sheet"),
      target: targets.get(attr(m[0], "r:id") ?? "") ?? "",
    })).filter((s) => s.target);

    const segments: TextSegment[] = [];
    let totalRows = 0;
    for (const sheet of sheets) {
      const xml = await read(`xl/${sheet.target}`);
      const rows: Array<{ row: number; cells: string[] }> = [];
      for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
        if (totalRows++ >= MAX_TABLE_ROWS) break;
        const rowNumber = Number(attr(rowMatch[1], "r")) || rows.length + 1;
        const cells: string[] = [];
        for (const cell of rowMatch[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const col = columnIndex(attr(cell[1], "r") ?? "A") - 1;
          if (col >= MAX_TABLE_COLUMNS) continue;
          const type = attr(cell[1], "t");
          const body = cell[2] ?? "";
          const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
          let value = "";
          if (type === "s" && raw !== undefined) value = shared[Number(raw)] ?? "";
          else if (type === "inlineStr") value = textOf(body);
          else if (type === "b") value = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : "";
          else if (raw !== undefined) value = decodeEntities(raw);
          cells[col] = value.replace(/\s+/g, " ").trim();
        }
        rows.push({ row: rowNumber, cells: Array.from(cells, (c) => c ?? "") });
      }
      segments.push(...rowsToSegments(rows, sheet.name));
    }
    return { segments };
  }
}
