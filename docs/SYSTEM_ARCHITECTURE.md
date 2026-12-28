# System Architecture

Next.js 15 (App Router, React 19) modular monolith deployed on Vercel, MongoDB Atlas via Mongoose 9, Cloudinary for private file storage, Groq (OpenAI-compatible API, called with `fetch`) for AI.

```
Browser ──HTTPS──► Next.js route handlers (src/app/api/v1/**)       ──► MongoDB Atlas
   │                  │  authedRoute(): CSRF → session → role → rate limit → handler → no-store
   │                  ▼
   │               Services (src/modules/**)  ── one class per concern, injected dependencies
   │                  ├── groq/        GroqGateway (round-robin + failover), credentials, usage
   │                  ├── progress/    entries, AI enrichment (leased)
   │                  ├── ingestion/   extractors, chunker, knowledge extractor, pipeline
   │                  ├── files/       upload intent/finalize/list, deletion state machine
   │                  ├── assistant/   tool loop, tools, retrieval, citation registry
   │                  ├── reports/     report builder, PDF/DOCX/CSV/MD renderers
   │                  └── maintenance/ cron sweeps (deletions, ingestion, enrichment)
   │
   └──signed direct upload──► Cloudinary (authenticated delivery) ◄── server: verify, download for extraction, destroy
                                                          Groq API ◄── server only, user's own keys
Vercel Cron ──Bearer CRON_SECRET──► /api/v1/internal/maintenance
```

## Source layout

```
src/
  app/                 Pages ((auth), (dashboard)) and API routes (api/v1) — thin
  components/          UI by feature: progress, library, assistant, reports, dashboard,
                       projects, notes, settings, layout, ui (shared primitives)
  hooks/               TanStack Query hooks per feature (use-progress, use-files, use-assistant, …)
  infrastructure/      database/models (Mongoose schemas + indexes), database/mongodb, storage/cloudinary
  lib/                 http (route wrapper), security (auth, CSRF, scopes, rate limit), crypto,
                       time (time-zone math), validation, ai (JSON output parsing), api (browser client)
  modules/             Business logic (services)
  providers/           React context providers (auth, query client)
scripts/               ensure-indexes, migrate-data, maintenance, create-admin, rotate-encryption
tests/                 unit, integration (real MongoDB), e2e (Playwright, production build)
```

## Conventions

- **Thin routes.** A handler parses input with Zod, builds an `AccessScope` with `scopeFrom(auth)` and calls one service method. Access level (`read`/`write`/`admin`/`superadmin`) and rate limit are declared as `authedRoute` options.
- **Services are classes** with constructor-injected collaborators (Groq client, storage provider, extractors) and a default singleton export. Tests construct them with fakes.
- **Interfaces at the boundaries:** `StorageProvider` (Cloudinary), `ContentExtractor` (one class per file format, chosen by `ExtractorRegistry`), `GroqClient` (HTTP).
- **Pure policy modules** (`quota-policy.ts`, `key-rotation.ts` ordering, `chunker.ts`, `knowledge-extractor.enforceProvenance`) hold the rules and are unit-tested without I/O.
- **State in MongoDB, never in the process.** Rotation counter, rate-limit buckets, processing leases, deletion state and retry metadata are documents, so behaviour is identical across serverless instances and restarts. No unawaited promises or in-memory queues.
- **Untrusted content.** User notes, document text and model output are data: delimited in prompts, validated with Zod, rendered as text (no HTML), and never used to build queries.

## Request lifecycle of a daily note

1. `POST /api/v1/progress-entries` → `authedRoute` (CSRF, session re-check against MongoDB, write role, AI rate limit).
2. `ProgressEntryService.create` saves the original note (idempotency key, work date in the user's zone).
3. `ProgressEnrichmentService.enrich` takes a lease, calls `GroqGateway.generate` (round-robin key), validates the JSON with `insightsSchema`, writes insights only if the entry's revision is unchanged.
4. Response contains the entry with an honest `enrichment.status` (`completed` or `failed` + reason).

## Long-running work on Vercel

Small/normal documents are processed synchronously in `POST /files/:id/ingest` (bounded to a 45 s budget inside a 60 s function). Anything unfinished (timeouts, failures, expired leases, failed deletions, failed enrichment) is picked up by the maintenance cron, which reads state from MongoDB. See [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md).
