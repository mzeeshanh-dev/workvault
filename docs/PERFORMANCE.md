# Performance Notes

## Database

- Every list query starts with `workspaceId` and is backed by a compound index ending in the sort field (`updatedAt` / `createdAt`). See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- Read paths use `.lean()` and explicit projections. Lists return a ≤280-character preview, never full `content`.
- Counts per project and dashboard figures use single aggregations instead of N queries.
- Redundant single-field indexes (Project had 10 indexes, User 4, AuditLog 7, …) were removed; `npm run db:ensure-indexes` drops obsolete ones.
- Groq usage windows (last minute / last day per quota group) are one aggregation over the `{quotaGroupId, timestamp}` index, bounded to 24 h.
- Autosave PATCH returns metadata only (not the document body).
- Connection reuse: one cached Mongoose connection per warm serverless instance (`maxPoolSize: 10`); `autoIndex` off in production.

Search uses an escaped, bounded regex. It scans within the tenant-filtered index range, which is fine at MVP scale. A MongoDB text index or Atlas Search would be the next step for large workspaces. That is keyword search, still in scope; semantic search is not.

## Network and client

- TanStack Query: 30 s default stale time, 4xx not retried, one retry for transient errors, `keepPreviousData` for paginated lists, 300 ms debounced searches.
- Polling only on the AI usage tab (15 s, paused in background tabs).
- The editor document query has `staleTime: Infinity`, so it is never refetched underneath the user.
- Uploads go straight to Cloudinary; no file bytes in functions.
- Groq: bounded input (8,000 characters), per-action output budgets, 25 s timeout, at most 3 calls per request.

## Bundle

First-load JS (production build): shared 87 kB; most pages 106–132 kB; the editor route is 248 kB (Tiptap + ProseMirror). Server-only code (Mongoose, Argon2, crypto, Cloudinary SDK, docx) is excluded from client bundles by `server-only`.

## Not yet measured

No load tests were run. Before a wider rollout, measure p95 latency of document save and list endpoints against Atlas from the Vercel region in use.
