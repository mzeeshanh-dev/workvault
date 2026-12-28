<div align="center">

# WorkVault

**A personal engineering memory.** Write what you worked on in your own words; WorkVault keeps it, structures it, makes it searchable, and answers questions about your real past work — with sources.

![Next.js](https://img.shields.io/badge/Next.js-15-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-green)
![License](https://img.shields.io/badge/License-MIT-yellow)

</div>

---

## Contents

- [Why WorkVault](#why-workvault)
- [What it does](#what-it-does)
- [Tech stack and architecture](#tech-stack-and-architecture)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Using it](#using-it)
- [Testing](#testing)
- [Deployment (Vercel)](#deployment-vercel)
- [Known limitations](#known-limitations)
- [Roadmap and milestones](#roadmap-and-milestones)
- [Documentation](#documentation)
- [License](#license)

## Why WorkVault

Developers work on several projects at once: features, bug fixes, API changes, investigations, decisions. Months later the details are gone, and status reports, interview answers or handovers get rebuilt from memory. Writing formal documentation after every task is tedious, so it rarely happens.

WorkVault makes recording cheap and retrieval reliable:

- **Capture in seconds.** Pick a project, type a rough note in English, Urdu, Roman Urdu or a mix, save. Your words are stored exactly as written.
- **AI structures, never rewrites history.** Groq extracts a summary, work items with honest statuses (implemented / in progress / investigated / planned / unresolved), bugs, modules, APIs, technologies and decisions. If AI fails, the note is still saved.
- **Your documents count too.** Upload existing PDFs, Word, Excel, CSV or Markdown files; their text and source-linked knowledge become searchable. Plans in a document are never treated as completed work.
- **Ask, and get evidence.** "What did I implement in Greenbot regarding seller credentials?" — the assistant searches your records with server-side tools and cites the exact entry, date, file and page.
- **Your keys, your data.** Each user brings their own Groq API keys (encrypted, used round-robin). Workspaces are isolated, and even the platform admin cannot read your content.

## What it does

| Area | Highlights |
|---|---|
| **Daily Progress** | Quick capture (today preselected, last project/module remembered), project **modules**, **same-day merge** (only new details added, then re-structured by AI), AI enrichment with validated output, idempotent saves, edit history with conflict detection, full-text timeline search, time-zone-correct work dates |
| **Documents** | Direct signed uploads to private Cloudinary storage; content verification (not the browser MIME type); ZIP-bomb protection; extraction with page / section / sheet+row locations; AI knowledge with provenance; duplicate detection; reliable deletion that also removes extracted knowledge |
| **Ask AI** | Groq tool calling over five scoped retrieval tools; project dropdown with **All projects**; citations to real records; honest "not in your records"; **Interview recall** mode |
| **Reports** | One-click periods, live preview, **cover page + cover letter + executive summary**, per-project columns, module filter, **landscape or portrait**; export **PDF, Word, CSV, Markdown** built only from saved entries |
| **Project context export** | Markdown brief for Claude Code and other AI coding agents, built from records with sources and explicit gaps |
| **Groq keys** | Multiple keys per user, AES-256-GCM encrypted, atomic round-robin across serverless instances, cooldowns on 429/403/5xx, invalidation on 401, bounded failover, usage dashboard |
| **Dashboard** | Quick capture, line charts (entries vs items done, busiest projects, your AI usage), recent work, outstanding items, accomplishments, uploads |
| **Super Admin console** | Overview KPIs and charts, users (suspend, promote, sign out everywhere), live activity incl. failed sign-ins, first-party traffic, AI usage, persisted error logs, and an ops AI assistant — metadata only. Vercel Web Analytics installed |
| **Notes** | Rich-text project notes (Tiptap) with templates, autosave, versions and AI writing helpers |
| **Platform** | Multi-user auth with refresh-token rotation and reuse detection, workspace RBAC, durable rate limiting, security headers, maintenance cron |

## Tech stack and architecture

Next.js 15 (App Router) · React 19 · TypeScript (strict) · Tailwind CSS · TanStack Query · Tiptap · MongoDB + Mongoose 9 · Zod 4 · jose · Argon2 · Cloudinary · Groq (OpenAI-compatible API via `fetch`) · unpdf / mammoth / JSZip (parsing) · pdfkit / docx (exports) · Vitest · Playwright

A modular monolith on Vercel. Routes are thin (`authedRoute`: CSRF → session → role → rate limit → handler → `no-store`); business logic lives in service classes; all distributed state (rotation counter, rate limits, processing leases, deletion state) is stored in MongoDB.

```
src/
  app/            pages and API routes (api/v1)
  components/     UI by feature: progress, library, assistant, reports, dashboard, projects, notes, settings, ui
  hooks/          TanStack Query hooks per feature
  infrastructure/ Mongoose models + indexes, MongoDB connection, Cloudinary adapter
  lib/            route wrapper, security, crypto, time zones, validation, API client
  modules/        services: progress, ingestion, files, groq, assistant, reports, projects, maintenance, …
scripts/          db:ensure-indexes, db:migrate, maintenance, admin:create, keys:rotate
tests/            unit, integration (real MongoDB), e2e (Playwright)
docs/             detailed documentation
```

See [docs/SYSTEM_ARCHITECTURE.md](docs/SYSTEM_ARCHITECTURE.md).

## Getting started

**Requirements:** Node.js ≥ 20.11 and MongoDB 6+ (local `mongod`, `docker compose -f docker-compose.dev.yml up -d`, or Atlas).

```bash
git clone <your-repo-url>
cd WorkVault
npm install
cp .env.example .env.local     # development runs with defaults; fill in Cloudinary to enable uploads
npm run db:seed                # indexes + migration + Super Admin from ADMIN_* variables
npm run dev                    # http://localhost:3000  (npm run dev:https to open it from other devices)
```

Upgrading an existing database from an earlier version: `npm run db:migrate` once (idempotent; old progress rows become entries, nothing is discarded).

## Configuration

All variables are listed in [`.env.example`](.env.example) and [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md). Production refuses missing or placeholder secrets.

| Group | Variables |
|---|---|
| App | `NEXT_PUBLIC_APP_URL` |
| Database | `MONGODB_URI` |
| Auth | `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_PEPPER` (+ optional issuer/audience) |
| Encryption | `APP_ENCRYPTION_KEY` (64 hex), `APP_ENCRYPTION_KEY_ID`, `APP_ENCRYPTION_PREVIOUS_KEYS` (rotation only) |
| Cloudinary | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `FILE_MAX_BYTES` |
| Groq | `GROQ_DEFAULT_MODEL`, `GROQ_TIMEOUT_MS` — no server key; users add their own |
| Cron | `CRON_SECRET` (protects the maintenance endpoint) |
| Admin seed | `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` — used by `npm run db:seed` (keep in `.env`, never commit) |

## Using it

The public landing page at `/` explains the product, with an interactive demo running on sample data, light and dark themes, and a "Start your work log" / "Open your dashboard" action. → [docs/LANDING_PAGE_DESIGN.md](docs/LANDING_PAGE_DESIGN.md)

1. **Add Groq keys** — Settings → AI providers. Add one or more keys (e.g. from different Groq accounts); each is tested and encrypted. Requests rotate 1 → 2 → 3 → … automatically; rate-limited or failing keys are skipped until their cooldown ends. → [docs/GROQ_CONFIGURATION.md](docs/GROQ_CONFIGURATION.md), [docs/GROQ_QUOTA_ROUTING.md](docs/GROQ_QUOTA_ROUTING.md)
2. **Set your time zone** — Settings → Account (detected at registration). It decides each note's work date and report boundaries.
3. **Record progress** — Daily Progress: choose the project, write, save. → [docs/DAILY_PROGRESS.md](docs/DAILY_PROGRESS.md)
4. **Upload documents** — Project → Documents, or the Documents page. Watch the status: *Indexed*, *No readable text* (scanned), *Duplicate*, *Failed* (with Reprocess). → [docs/DOCUMENT_INGESTION.md](docs/DOCUMENT_INGESTION.md), [docs/CLOUDINARY_STORAGE.md](docs/CLOUDINARY_STORAGE.md)
5. **Ask AI** — choose a project or All projects; switch to Interview recall to prepare explanations of real work. → [docs/RECORDS_ASSISTANT.md](docs/RECORDS_ASSISTANT.md)
6. **Administer** — Super Admins get **Admin** in the sidebar. → [docs/ADMIN_CONSOLE.md](docs/ADMIN_CONSOLE.md)
7. **Export** — Reports (PDF/Word/CSV/Markdown) or "Export context for AI agents" on a project. → [docs/PROGRESS_REPORTS.md](docs/PROGRESS_REPORTS.md)
8. **Delete safely** — deleting a document removes the Cloudinary file and its extracted knowledge; failures are shown and retryable. → [docs/DOCUMENT_DELETION_LIFECYCLE.md](docs/DOCUMENT_DELETION_LIFECYCLE.md)

## Testing

```bash
npm run typecheck && npm run lint
npm test                          # unit + integration (needs MongoDB)
npm run build && npm run test:e2e # Playwright against the production build
```

Current results: 106 unit + 133 integration + 14 end-to-end tests passing; production build passing; `npm audit --omit=dev` clean. Groq and Cloudinary are **mocked** in tests (realistic response shapes and failures); a real-provider smoke test is described in [docs/TESTING.md](docs/TESTING.md).

## Deployment (Vercel)

1. Create MongoDB Atlas and Cloudinary accounts.
2. Import the repo into Vercel; set the environment variables for Production and Preview separately.
3. Run `npm run db:migrate` (existing databases) and `npm run db:ensure-indexes` against the production database.
4. `vercel.json` schedules the maintenance cron (retries for deletions, document processing and AI enrichment); set `CRON_SECRET`.

Details: [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md).

## Known limitations

- Groq and Cloudinary integrations are verified only against mocks so far; run the smoke test with real credentials before relying on them.
- No OCR (scanned PDFs are stored but not searchable); legacy `.doc`/`.xls` are not accepted.
- PDF exports render Latin-1 only (Urdu script appears as "?"; use DOCX/CSV for those).
- On Vercel Hobby the maintenance cron runs daily; users can retry immediately from the UI.
- No Content-Security-Policy yet; no workspace invitation UI, password reset or email verification.

Full list: [docs/QA_VERIFICATION_REPORT.md](docs/QA_VERIFICATION_REPORT.md).

## Roadmap and milestones

- [x] Projects, daily progress with AI structuring, notes and templates
- [x] Document ingestion, records assistant, progress reports, admin console
- [x] Assistant retrieval by date and intent ([audit](docs/AI_CHATBOT_AUDIT.md))
- [ ] Assistant evaluation against a live model
- [ ] **Voice transcription:** dictate a progress entry (Groq Whisper), in any language, saved with an English summary
- [ ] **Voice assistant:** ask the records assistant by voice and have answers read aloud
- [ ] Voice recap of the day or week
- [ ] Password reset, email verification and workspace invitations
- [ ] Content-Security-Policy, OCR for scanned PDFs

## Documentation

[Product scope](docs/PRODUCT_SCOPE.md) · [Architecture](docs/SYSTEM_ARCHITECTURE.md) · [Database](docs/DATABASE_SCHEMA.md) · [API](docs/API_REFERENCE.md) · [Security](docs/AUTHENTICATION_SECURITY.md) · [Daily progress](docs/DAILY_PROGRESS.md) · [Ingestion](docs/DOCUMENT_INGESTION.md) · [Cloudinary](docs/CLOUDINARY_STORAGE.md) · [Deletion lifecycle](docs/DOCUMENT_DELETION_LIFECYCLE.md) · [Groq](docs/GROQ_CONFIGURATION.md) · [Key rotation](docs/GROQ_QUOTA_ROUTING.md) · [Assistant](docs/RECORDS_ASSISTANT.md) · [Reports](docs/PROGRESS_REPORTS.md) · [Notes](docs/NOTES.md) · [Deployment](docs/VERCEL_DEPLOYMENT.md) · [Environment](docs/ENVIRONMENT_VARIABLES.md) · [Local development](docs/LOCAL_DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [QA report](docs/QA_VERIFICATION_REPORT.md) · [Audit](docs/IMPLEMENTATION_AUDIT.md) · [Landing page design](docs/LANDING_PAGE_DESIGN.md)

## License

Released under the [MIT License](LICENSE).
