# Vercel Deployment

Target: Next.js 15 on Vercel, MongoDB Atlas, Cloudinary, user-supplied Groq keys, one Vercel Cron job. No VPS, queue, Redis, vector database or persistent filesystem is required.

## Compatibility (verified in code and build)

- All API routes are `runtime = "nodejs"`, `dynamic = "force-dynamic"`. AI, ingestion and maintenance routes set `maxDuration = 60` (Hobby with Fluid Compute allows this; otherwise use a plan whose limit is ≥ 60 s).
- Stateless functions; one cached Mongoose connection per warm instance (`maxPoolSize: 10`, `serverSelectionTimeoutMS: 5000`, `autoIndex` off in production).
- **No process-local state** for distributed behaviour: rate limits (`ratelimitbuckets`), Groq round-robin counter (`groqrotationcursors`), processing leases, deletion state and retry metadata are MongoDB documents.
- No unawaited background promises or in-memory queues. Unfinished work is resumed by the cron (below).
- File bytes never pass through functions on upload (direct signed uploads). Extraction downloads are streamed with a size cap (`FILE_MAX_BYTES`) and processing stops at a 45 s budget.
- Server-only native/large packages are external (`serverExternalPackages`: argon2, mongoose, pdfkit, mammoth, unpdf). pdfkit font metrics are traced into `/api/v1/reports` (`outputFileTracingIncludes`). `unpdf` ships a serverless build of pdf.js (no canvas).
- `Cache-Control: no-store` on every API response and download; security headers on all routes; image optimizer disabled.
- `npm run build` passes (Next.js 15.5.31).

## Steps

1. **MongoDB Atlas** — cluster + database user limited to one database; allow Vercel egress.
2. **Cloudinary** — cloud name, API key, API secret (uploads are signed; no preset).
3. **Vercel project** — import the repo, framework Next.js, `npm run build`, Node 20+.
4. **Environment variables** for Production and Preview **separately** ([ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md)): `NEXT_PUBLIC_APP_URL`, `MONGODB_URI`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_PEPPER`, `APP_ENCRYPTION_KEY` (+ `APP_ENCRYPTION_KEY_ID`), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CRON_SECRET`; optional `FILE_MAX_BYTES`, `GROQ_DEFAULT_MODEL`, `GROQ_TIMEOUT_MS`.
5. **Migrate + indexes** from a trusted machine with the production `MONGODB_URI`: `npm run db:migrate` (existing databases only; idempotent), then `npm run db:ensure-indexes`.
6. **First admin** (optional): `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run admin:create`.
7. **Cron** — `vercel.json` schedules `GET /api/v1/internal/maintenance` daily at 03:00 UTC (the Hobby plan only allows daily crons). Vercel sends `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set. On Pro, a schedule such as `*/15 * * * *` gives faster automatic retries. Users can always retry immediately from the UI; the cron is the safety net.
8. **Smoke test** with real providers: [TESTING.md#real-provider-smoke-test](TESTING.md#real-provider-smoke-test).

## What the maintenance run does

Bounded to ~50 s: (1) advance up to 20 unfinished file deletions and clean up never-finalized uploads; (2) process one queued/failed/expired-lease document; (3) retry up to 5 failed/pending AI enrichments (60 s back-off, ≤ 5 attempts). Locally or from another scheduler: `npm run maintenance`.

## Secrets

| Secret | Rotation impact |
|---|---|
| `ACCESS_TOKEN_SECRET` | Everyone re-authenticates via refresh within 10 minutes |
| `REFRESH_TOKEN_PEPPER` | All sessions end |
| `APP_ENCRYPTION_KEY` | Rotate with key IDs + `npm run keys:rotate` (no data loss) |
| `CLOUDINARY_API_SECRET` | Rotate in Cloudinary and Vercel together |
| `CRON_SECRET` | Update in Vercel; takes effect on next deploy |
