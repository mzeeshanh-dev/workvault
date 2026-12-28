/**
 * Supported upload formats. The extension decides what a file claims to be; the bytes are
 * verified against that claim during ingestion (the browser's MIME type is never trusted).
 */
export type FileKind = "pdf" | "docx" | "xlsx" | "csv" | "txt" | "md" | "json" | "png" | "jpg" | "webp";

export interface FileTypeInfo {
  kind: FileKind;
  mimeType: string;
  /** Whether text can be extracted and made searchable. */
  extractable: boolean;
  /** Cloudinary resource type. */
  resourceType: "raw" | "image";
}

export const FILE_TYPES: Record<string, FileTypeInfo> = {
  pdf: { kind: "pdf", mimeType: "application/pdf", extractable: true, resourceType: "raw" },
  docx: { kind: "docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extractable: true, resourceType: "raw" },
  xlsx: { kind: "xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", extractable: true, resourceType: "raw" },
  csv: { kind: "csv", mimeType: "text/csv", extractable: true, resourceType: "raw" },
  txt: { kind: "txt", mimeType: "text/plain", extractable: true, resourceType: "raw" },
  md: { kind: "md", mimeType: "text/markdown", extractable: true, resourceType: "raw" },
  markdown: { kind: "md", mimeType: "text/markdown", extractable: true, resourceType: "raw" },
  json: { kind: "json", mimeType: "application/json", extractable: true, resourceType: "raw" },
  png: { kind: "png", mimeType: "image/png", extractable: false, resourceType: "image" },
  jpg: { kind: "jpg", mimeType: "image/jpeg", extractable: false, resourceType: "image" },
  jpeg: { kind: "jpg", mimeType: "image/jpeg", extractable: false, resourceType: "image" },
  webp: { kind: "webp", mimeType: "image/webp", extractable: false, resourceType: "image" },
};

export const ACCEPTED_EXTENSIONS = Object.keys(FILE_TYPES);

/** Lower-case extension of a filename without the dot ("" when there is none). */
export function extensionOf(filename: string): string {
  const match = /\.([A-Za-z0-9]{1,10})$/.exec(filename.trim());
  return match ? match[1].toLowerCase() : "";
}

export function fileTypeFor(filename: string): FileTypeInfo | null {
  return FILE_TYPES[extensionOf(filename)] ?? null;
}

const startsWith = (buf: Uint8Array, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

/** Decodes UTF-8 strictly; null if the bytes are not valid UTF-8 text (or contain NUL bytes). */
export function decodeUtf8Text(buf: Uint8Array): string | null {
  if (buf.includes(0)) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    return null;
  }
}

/**
 * Checks that the bytes really are what the extension claims. Office formats are ZIP
 * containers, distinguished by their main part (checked later when the archive is opened).
 */
export function matchesSignature(kind: FileKind, buf: Uint8Array): boolean {
  switch (kind) {
    case "pdf":
      // "%PDF-" may be preceded by a little junk; the spec allows it within the first 1024 bytes.
      return Buffer.from(buf.subarray(0, 1024)).includes("%PDF-");
    case "docx":
    case "xlsx":
      return startsWith(buf, [0x50, 0x4b, 0x03, 0x04]);
    case "png":
      return startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "jpg":
      return startsWith(buf, [0xff, 0xd8, 0xff]);
    case "webp":
      return startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8);
    case "csv":
    case "txt":
    case "md":
    case "json":
      return decodeUtf8Text(buf.subarray(0, Math.min(buf.length, 64 * 1024))) !== null || decodeUtf8Text(buf) !== null;
  }
}

export interface ZipLimits {
  maxEntries: number;
  maxTotalUncompressed: number;
  maxRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: 5000, maxTotalUncompressed: 200 * 1024 * 1024, maxRatio: 150 };

/**
 * Reads the ZIP central directory (without decompressing anything) and rejects archives that
 * would expand to an unsafe size — ZIP-bomb protection for DOCX/XLSX.
 */
export function inspectZip(buf: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): { entries: string[]; totalUncompressed: number } {
  const EOCD = 0x06054b50;
  const minEocd = 22;
  let eocd = -1;
  for (let i = buf.length - minEocd; i >= Math.max(0, buf.length - 65_557); i--) {
    if (buf.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a valid ZIP container");

  const entryCount = buf.readUInt16LE(eocd + 10);
  const dirOffset = buf.readUInt32LE(eocd + 16);
  if (entryCount > limits.maxEntries) throw new Error("Archive has too many entries");
  if (entryCount === 0xffff || dirOffset === 0xffffffff) throw new Error("ZIP64 archives are not supported");

  const entries: string[] = [];
  let total = 0;
  let p = dirOffset;
  for (let n = 0; n < entryCount; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error("Corrupt ZIP central directory");
    const uncompressed = buf.readUInt32LE(p + 24);
    const nameLength = buf.readUInt16LE(p + 28);
    const extraLength = buf.readUInt16LE(p + 30);
    const commentLength = buf.readUInt16LE(p + 32);
    entries.push(buf.toString("utf8", p + 46, p + 46 + nameLength));
    total += uncompressed;
    if (total > limits.maxTotalUncompressed) throw new Error("Archive expands beyond the allowed size");
    p += 46 + nameLength + extraLength + commentLength;
  }
  if (buf.length > 0 && total / buf.length > limits.maxRatio) throw new Error("Archive compression ratio is suspicious");
  return { entries, totalUncompressed: total };
}
