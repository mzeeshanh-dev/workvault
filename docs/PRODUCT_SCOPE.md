# WorkVault — Product Scope

WorkVault is a **personal engineering memory**. A developer records what they worked on each day in their own words, uploads the project documents they already have, and months later asks questions about their real past work, prepares interview explanations, or exports accurate progress reports.

It is not a company wiki, a project-management tool or a Notion clone. Reliability of the historical record comes before feature count: original input is never replaced, AI output is validated and labelled as interpretation, and every assistant answer cites the records it used.

## Core workflow

1. Create a project (Greenbot, Crop Monitoring, …).
2. Open **Daily Progress**, pick the project, write naturally (English, Urdu, Roman Urdu or mixed), save.
3. WorkVault saves the original note first, then asks Groq (with the user's own keys) to structure it: summary, description, work items with honest statuses, bugs, modules, APIs, technologies, decisions, blockers, pending work, keywords.
4. Upload existing project documents (PDF, DOCX, XLSX, CSV, Markdown, TXT). Text is extracted with its location (page, section, sheet/rows) and AI extracts source-linked knowledge, distinguishing documented work from plans.
5. **Ask AI**: a tool-calling assistant searches entries, document knowledge and notes, scoped to one project or all, and answers with citations. **Interview recall** mode turns the evidence into a spoken explanation and lists what the records do not cover.
6. **Reports**: pick project, period and grouping; preview and export PDF, Word, CSV or Markdown built only from saved entries.

## Status

| Area | Status | Details |
|---|---|---|
| Multi-user auth, sessions, refresh rotation with reuse detection | Implemented, tested | [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md) |
| Workspaces + RBAC (Owner/Admin/Member/Viewer), personal workspace by default | Implemented, tested | No invitation UI yet |
| Projects with profile (description, technologies, repository/deployment URLs) | Implemented, tested | |
| Daily progress capture, AI enrichment, edit history, optimistic concurrency, idempotency | Implemented, tested (mocked Groq) | [DAILY_PROGRESS.md](DAILY_PROGRESS.md) |
| Document upload to private Cloudinary storage | Implemented, tested (mocked Cloudinary) | [CLOUDINARY_STORAGE.md](CLOUDINARY_STORAGE.md) |
| Text extraction + AI knowledge extraction with provenance | Implemented, tested (mocked Groq) | [DOCUMENT_INGESTION.md](DOCUMENT_INGESTION.md) |
| Deletion lifecycle keeping Cloudinary and MongoDB consistent | Implemented, tested (mocked Cloudinary) | [DOCUMENT_DELETION_LIFECYCLE.md](DOCUMENT_DELETION_LIFECYCLE.md) |
| Groq: per-user encrypted keys, atomic round-robin, cooldowns, bounded failover | Implemented, tested (mocked Groq) | [GROQ_CONFIGURATION.md](GROQ_CONFIGURATION.md), [GROQ_QUOTA_ROUTING.md](GROQ_QUOTA_ROUTING.md) |
| Records assistant with Groq tool calling, citations, interview recall mode | Implemented, tested (mocked Groq) | [RECORDS_ASSISTANT.md](RECORDS_ASSISTANT.md) |
| Progress reports (daily/weekly/monthly; PDF, DOCX, CSV, Markdown) | Implemented, tested | [PROGRESS_REPORTS.md](PROGRESS_REPORTS.md) |
| Project context export for AI coding agents | Implemented, tested | [PROGRESS_REPORTS.md](PROGRESS_REPORTS.md#project-context-export) |
| Dashboard from real data (today/week/month, 30-day timeline, open items, accomplishments, uploads) | Implemented, tested | |
| Project notes (Tiptap rich text, templates, versions, AI writing/Documenter) | Implemented, tested | [NOTES.md](NOTES.md), [AUTOSAVE_AND_VERSIONING.md](AUTOSAVE_AND_VERSIONING.md), [AI_WRITING_ASSISTANT.md](AI_WRITING_ASSISTANT.md) |
| Durable (MongoDB) rate limiting, maintenance cron for retries | Implemented, tested | [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md) |
| Super Admin account administration (no content access) | Implemented, tested | |

"Tested (mocked …)" means verified against fakes that reproduce the provider's real response shapes and failures; no real Groq or Cloudinary account was used. See [QA_VERIFICATION_REPORT.md](QA_VERIFICATION_REPORT.md).

## Deliberately not built

- Vector databases, embeddings, Qdrant, Ollama, semantic search. Retrieval is MongoDB text indexes plus exact filters, driven by Groq tool calling.
- Legacy `.doc` / `.xls`, PowerPoint, macro-enabled Office files, OCR of scanned PDFs (detected and reported as "no readable text").
- Real-time collaborative editing (revision checks instead), workspace invitations UI, email verification and password reset.

## Removed in this iteration

The configurable "progress report tables" (columns, dropdown options, per-column AI summarizer) were replaced by daily entries + generated reports, which match the product vision. Existing rows are converted, not lost: `npm run db:migrate` turns each old row into an entry whose original input is the old column values ("Label: value" lines).
