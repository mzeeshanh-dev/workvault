# Progress Reports and Exports

Reports are generated from saved progress entries only. Code: `src/modules/reports/report.service.ts` (data), `report-export.ts` (renderers), route `GET /api/v1/reports`, page `/reports`.

## Selecting

`projectId` (or all projects of the workspace), `from`/`to` (inclusive, ≤ 400 days), `grouping` daily | weekly (ISO weeks, Monday) | monthly, `format` pdf | docx | csv | md (`json` returns the preview data).

## Date semantics

Filtering uses each entry's **work date** (`YYYY-MM-DD` the user chose, in their time zone) — not the time it was recorded. Timestamps are stored in UTC; the "documents uploaded in this period" section converts the period to UTC bounds in the user's configured IANA zone (`dateRangeBounds`, DST-aware). Entries outside the range are never included (tested at the boundaries).

## Content

Title, project(s), period, generation date, totals (entries, active days), then per group a table: **Date · (Project) · Work summary · Detailed description** (description plus accomplishments, issues, solutions, modules/APIs, technologies, pending). Entries without AI enrichment show the original note, marked "(Original note — no AI summary)". After the table: pending/follow-up items and documents uploaded in the period. An empty period says "No progress was recorded in this period."

No AI is used to build reports, so every row is a real saved record.

## Formats

| Format | Implementation | Notes |
|---|---|---|
| PDF | `pdfkit` on the server, landscape A4, repeated table header, page footer "title · Page x of y" | Built-in Helvetica covers Latin-1: other scripts (e.g. Urdu) are replaced with "?" in the PDF only; use DOCX/CSV for those notes. `outputFileTracingIncludes` ships pdfkit's font metrics to the Vercel function |
| DOCX | `docx`, landscape, shaded headers, page-number footer | Full Unicode |
| CSV | UTF-8 with BOM (Excel), every cell quoted; cells starting with `= + - @` are prefixed with `'` (formula-injection safe) | |
| Markdown | Tables per group, pipes escaped | |

Downloads use an authenticated `fetch` → blob in the browser, so errors show a message instead of a JSON page.

## Project context export

`GET /api/v1/projects/:id/context-export` (button "Export context for AI agents" on the project page) produces a Markdown brief for Claude Code or other coding agents: overview (status, description, repository, deployment, recorded period), tech stack (declared + counted from entries/knowledge), modules and APIs worked on, implemented functionality, architecture/technical details, decisions, known issues and blockers, pending work, recent progress, source documents. It is **deterministic** (no AI): every item carries its source (`progress 2026-12-07` or `file, Page 4`), planned items are labelled as not evidence of implementation, and empty sections say "_not recorded_".

## Tests

`tests/integration/reports-and-ops.test.ts`: range filtering and ordering, AI fields vs original notes, open items, weekly/monthly grouping across projects, empty periods, invalid ranges/formats, real PDF (`%PDF-…%%EOF`), DOCX (unzipped XML contains rows), CSV, Markdown, no-store; context export content and gaps. Unit: grouping labels, range validation, CSV injection, Markdown escaping, PDF character safety. E2E: preview + real PDF download.

## Report design and options

- **Cover page**: project, period (from / to), prepared by (the signed-in user), prepared for,
  generated date and time zone, workspace, and four headline numbers.
- **Cover letter** (optional, `coverLetter=true` default): addressed to *Prepared for*, written
  only from the report's own numbers and names; no AI.
- **Executive summary**: totals, work by module (bars), key accomplishments, technologies.
- **Tables** use the project's chosen **report columns** (asked when the project is created:
  Date, Module, Work summary, Detailed description, Status of work items, Accomplishments, Bugs &
  issues, Solutions, Technologies, Pending & blockers, Tags, Original note). Lists without their own
  column are folded into the detailed description, so nothing is lost. "All projects" reports use
  the defaults plus a Project column.
- `orientation=landscape|portrait`, `moduleName=` filter, `preparedFor=`.
- The reports page has one-click periods (Today, This week, Last week, Last 7 days, This month,
  Last month, Last 30 days) and a live preview; Download uses exactly the previewed options.

## "Insecure download" warnings

Chrome blocks or warns about downloads from pages served over plain HTTP on a non-localhost
address (for example `http://192.168.x.x:3000`). On `http://localhost:3000` and on the HTTPS
Vercel deployment there is no warning. To open the dev server from another device, use
`npm run dev:https` (Next.js generates a local certificate).

## Narration

Reports are written in the author's voice. The cover letter says "Please find enclosed my … report", "I recorded 12 progress entries across 8 working days, completed 20 work items and fixed 3 bugs", "I worked on the following modules…". Row text comes from entry insights rewritten to the first person (see [DAILY_PROGRESS.md](DAILY_PROGRESS.md#first-person-narration)), so older entries read the same way.
