# Document Ingestion

Uploaded project documents become searchable text (with source locations) and AI-extracted, source-linked knowledge. Code: `src/modules/ingestion/` — `file-types.ts`, `extractors/*`, `chunker.ts`, `knowledge-extractor.ts`, `ingestion.service.ts`.

## Supported formats

| Extension | Extraction | Location kept |
|---|---|---|
| `.pdf` | text layer per page (pdf.js via `unpdf`, no rendering, no font loading); max 500 pages | `Page n` |
| `.docx` | `mammoth` → paragraphs, lists, tables grouped by heading; images dropped | `Section: <heading>` |
| `.xlsx` | sheet XML read directly; shared/inline strings, numbers, booleans; **formulas never evaluated** (cached values only); max 20 000 rows, 60 columns | `Sheet <name>, rows a–b` |
| `.csv` | RFC 4180 parser | `rows a–b` |
| `.md` / `.markdown` | sections by heading (headings in code fences ignored) | `Section: <heading>` |
| `.txt`, `.json` | paragraphs | `Paragraphs a–b` |
| `.png`, `.jpg`, `.webp` | stored only (`not_applicable`) | — |

Not accepted: `.doc`, `.xls`, `.pptx`, macro-enabled files (`.docm`, `.xlsm`), archives, executables. No OCR: a scanned PDF is detected and reported as **"no machine-readable text"** (stored, not searchable).

## Pipeline

1. **Upload intent** — the extension decides the claimed type (the browser MIME type is ignored); size checked against `FILE_MAX_BYTES`; the browser's SHA-256 (optional) gives an early `409 DUPLICATE_FILE`. The server generates the Cloudinary `public_id`. → [CLOUDINARY_STORAGE.md](CLOUDINARY_STORAGE.md)
2. **Finalize** — upload signature verified; real size/format/asset id read back from Cloudinary.
3. **Ingest** (`POST /files/:id/ingest`, called by the browser right after finalize) — atomic lease (`processing`, 120 s), then:
   - bounded server-side download (stream aborted beyond `FILE_MAX_BYTES`, 20 s timeout);
   - server SHA-256 → identical active file in the same project ⇒ `duplicate` (not indexed twice);
   - **signature check** of the bytes against the extension (`%PDF-`, ZIP for DOCX/XLSX plus the expected main part, PNG/JPEG/WebP magic, strict UTF-8 without NUL bytes for text) ⇒ `SIGNATURE_MISMATCH`;
   - **ZIP-bomb check** for DOCX/XLSX by reading the central directory (≤ 5 000 entries, ≤ 200 MB uncompressed, ratio ≤ 150) before anything is decompressed;
   - extraction → located segments → chunks of ≤ 1 800 characters (long segments become "(part n)"), ≤ 400 000 characters per file (`truncated` flag beyond that);
   - chunks saved; then knowledge extraction (below) if the owner has an active Groq key, otherwise `knowledgeStatus: skipped` (text is still searchable);
   - the file's previous chunks and knowledge are **replaced**, so re-processing never duplicates;
   - if a deletion started meanwhile, the derived records are removed again and nothing is reported;
   - `completed` with page/chunk/knowledge counts is written last.

A 45-second budget keeps a run inside a 60-second Vercel function; remaining knowledge batches are skipped and the result is marked partial. Failures are recorded (`failed`, error code, attempts) and retried via **Reprocess** or the maintenance cron (≤ 3 automatic attempts, expired leases resumed).

## Knowledge extraction and provenance

Chunks are sent in batches of ≤ 14 000 characters (≤ 4 batches) labelled `[C#] (location)`. The model returns items `{type, statement, chunk, excerpt, verification, confidence, topics}`, validated per item (invalid items dropped). Server-side rules (`enforceProvenance`):

- the cited chunk must exist; its location becomes the item's location;
- the excerpt must appear **verbatim** in that chunk, otherwise it is removed and confidence capped at 0.4;
- `implemented` requires `verification: documented_claim`; intent ("will", "should", "considering") is reclassified as `planned` — a requirements document never becomes a record of completed work.

Each knowledge item has exactly one source file (`fileId`), which makes deletion exact.

## Tests

Unit (`tests/unit/ingestion.test.ts`, 20): extension/signature/UTF-8 checks, ZIP-bomb rejection, real generated PDF/DOCX/XLSX extraction with locations, scanned PDF, corrupt PDF, CSV/Markdown/text, chunking/truncation, provenance rules, tolerant output parsing, batching. Integration (`tests/integration/documents-ingestion.test.ts`): upload validation, server-generated public ids, forged signatures, duplicates (browser and server checksum), PDF/DOCX/XLSX ingestion with knowledge classification, scanned PDF, disguised files, idempotent re-ingestion, download failure + retry, access-controlled download URLs.
