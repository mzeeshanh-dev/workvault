# Projects and Notes (rich-text documents)

> In the UI these are **Notes** (`/notes`); the API keeps the path `/api/v1/documents`. Uploaded files are a separate feature — see [DOCUMENT_INGESTION.md](DOCUMENT_INGESTION.md).

## Projects

- Create / edit (name, description, status, technologies) — `ProjectFormDialog`.
- Archive / restore: status `archived`; archived projects are hidden from the default list (`status=current`) and shown with `status=all` or `status=archived`.
- Permanent delete (workspace Owner/Admin, type-the-name confirmation): removes documents, versions, folders and files (files are deleted from Cloudinary; failures are flagged for retry).
- Project page shows real statistics: documents by status, words, files, storage bytes. It has two tabs: **Documents** and **Files**.

## Documents

Model: `ProjectDocument` (see [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md)).

- **Source of truth:** Tiptap/ProseMirror JSON in `content`. The server validates its structure (`lib/documents/tiptap.ts#validateTiptapDoc`) and derives `plainText` and `wordCount` itself. A client-supplied `plainText` is ignored.
- **Types:** general, overview, architecture, decision, meeting, research, progress.
- **Status:** draft, published, archived. Archiving is soft (status + `archivedAt`) and reversible. `DELETE /documents/:id` archives.
- **Listing** (`components/notes/note-list.tsx`): debounced search (300 ms) over title and text, status filter (default "draft & published"), type filter, server-side pagination (12 per page), archive/restore actions with confirmation.
- **Search** uses escaped, case-insensitive regex over `title` and `plainText`, bounded to 100 characters and always scoped to the workspace (and project, if given). This is plain text matching, not semantic search.

## Editor (`components/notes/tiptap-editor.tsx`)

Extensions: StarterKit (paragraph, H1–H3, bold, italic, strike, code, code block, blockquote, bullet/ordered lists, horizontal rule, history), Underline, Link (http/https/mailto only, `rel="noopener noreferrer nofollow"`), Placeholder, Table (+ row/column add/delete and delete-table controls shown while the cursor is in a table).

- Toolbar is sticky, keyboard focusable, with `aria-label`/`aria-pressed` on every control.
- Link entry uses an inline popover with validation, replacing `window.prompt`.
- `immediatelyRender: false` avoids SSR hydration mismatches.
- Content column is limited to ~72 characters for long-form reading; wide tables scroll horizontally.
- Read-only for VIEWER role and while a save conflict is unresolved.

## Editor page (`app/(dashboard)/notes/[id]/page.tsx`)

- Save indicator: Saved (time) / Unsaved changes / Saving… / Save failed / Conflict.
- Type and status selectors (saved through autosave), **History**, **Export**, **Save** (Ctrl/Cmd + S).
- Error banner with "Retry now"; conflict banner with "Copy my version" and "Load latest".
- Warning before leaving: `beforeunload` for tab close/refresh, plus a capture-phase click guard for in-app links while changes are unsaved. A best-effort `keepalive` save fires on unmount.

## Export

- `GET /api/v1/documents/:id/export?format=docx` — Word document built with `docx` (headings, marks incl. underline, links, nested lists, numbered lists with restart per list, quotes, code blocks, tables, rules).
- `?format=md` — GitHub-flavoured Markdown.
- PDF: "Print / save as PDF" uses the browser with print styles that hide the app chrome and print dark text on white. No server-side PDF dependency.

The unused `pdfkit` dependency and the unused `Export` job model were removed; exports are synchronous and small.

## Tests

- `tests/unit/tiptap.test.ts`: plain-text derivation, validation (roots, types, depth), Markdown.
- `tests/integration/documents.test.ts`: create/reopen with identical JSON, server-derived text, malformed content, filters/search/pagination, archive/unarchive, exports, dashboard figures, tenant isolation, viewer role.
- E2E: create → type with formatting → autosave → reload → reopen → history → export.
