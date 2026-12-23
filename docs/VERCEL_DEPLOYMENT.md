# Vercel Deployment

Target: Next.js on Vercel (native support, no Dockerfile), MongoDB Atlas, Cloudinary, user-supplied Groq keys. Nothing else is required: no VPS, no Qdrant, no queue, no persistent filesystem, no long-running process.

## Compatibility checklist (verified in code)

- [x] All API routes `runtime = "nodejs"` and `dynamic = "force-dynamic"`; no build-time execution (confirmed in the build output).
- [x] Stateless functions; the MongoDB connection is cached per warm instance.
- [x] No file bodies through functions (direct signed uploads); DOCX export is generated in memory.
- [x] Groq calls time out at 25 s; AI and Groq routes set `maxDuration = 60` (requires a plan that allows it; Hobby caps lower).
- [x] `Cache-Control: no-store` on every API response; pages are client-rendered shells with no private data in static HTML.
- [x] `server-only` keeps secrets out of client bundles.
- [x] `npm run build` passes.

Known limitation: the per-IP rate limiter is in memory, so it is per instance. Account lockout (MongoDB) is global. For global rate limits, add a shared store (e.g. Upstash Redis).

## Steps

1. **MongoDB Atlas**: create a cluster and a database user with access to one database; allow Vercel egress (Atlas "0.0.0.0/0" with a strong password, or Vercel's static IPs / private networking on paid plans).
2. **Cloudinary**: note cloud name, API key, API secret. No upload preset is needed (uploads are signed).
3. **Vercel project**: import the repo; framework Next.js; build `npm run build`; Node 20+.
4. **Environment variables** (Production and Preview **separately**; never reuse production secrets in Preview): see [ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md). Set `NEXT_PUBLIC_APP_URL` to the deployment URL (it is also the allowed CSRF origin; for preview URLs the request `Host` is accepted as well).
5. **Indexes**: from a trusted machine with the production `MONGODB_URI`: `npm run db:ensure-indexes` (`autoIndex` is off in production).
6. **First admin** (optional): `ADMIN_EMAIL=… ADMIN_PASSWORD=… npm run admin:create` against production.
7. **Smoke test**: follow [TESTING.md#real-provider-smoke-test](TESTING.md#real-provider-smoke-test).
8. **Cleanup job** (optional): run `npm run storage:cleanup` periodically if storage deletions fail.

## Secrets per environment

| Secret | Rotation impact |
|---|---|
| `ACCESS_TOKEN_SECRET` | Rotating signs everyone out within 10 minutes; refresh still works |
| `REFRESH_TOKEN_PEPPER` | Rotating invalidates all sessions (all users must sign in again) |
| `APP_ENCRYPTION_KEY` | Rotate with key IDs + `npm run keys:rotate` (no data loss) |
| `CLOUDINARY_API_SECRET` | Rotate in the Cloudinary console and Vercel together |
