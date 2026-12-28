# Performance Notes

## Database

- Every list query starts with `workspaceId` and is backed by a compound index ending in the sort field (`updatedAt` / `createdAt`). See [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).
- Read paths use `.lean()` and explicit projections. Lists return a ≤280-character preview, never full `content`.
- Counts per project and dashboard figures use single aggregations instead of N queries.
- Redundant single-field indexes (Project had 10 indexes, User 4, AuditLog 7, …) were removed; `npm run db:ensure-indexes` drops obsolete ones.
- Groq usage windows (last minute / last day per quota group) are one aggregation over the `{quotaGroupId, timestamp}` index, bounded to 24 h.
- Autosave PATCH returns metadata only (not the document body).
- Connection reuse: one cached Mongoose connection per warm serverless instance (`maxPoolSize: 10`); `autoIndex` off in production.

Search: progress entries, document chunks, knowledge items and notes use MongoDB **text indexes** (with an escaped, bounded regex fallback when an index is missing). All retrieval is limited (≤ 25 results per tool call, 7 000 characters per tool result) and always filtered by workspace and project.

## Network and client

- TanStack Query: 30 s default stale time, 4xx not retried, one retry for transient errors, `keepPreviousData` for paginated lists, 300 ms debounced searches.
- Polling only on the AI usage tab (15 s, paused in background tabs) and in the document library while a file is queued or processing (5 s, stops when done).
- The editor document query has `staleTime: Infinity`, so it is never refetched underneath the user.
- Uploads go straight to Cloudinary; no file bytes in functions.
- Groq: bounded inputs (notes ≤ 12 000 chars, knowledge batches ≤ 14 000 chars), per-purpose output budgets, 25 s timeout, at most 4 calls per generation, at most 4 tool rounds / 10 tool calls per question.
- Rotation and rate limiting cost one indexed `$inc` upsert each.

## Bundle

First-load JS (Next.js 15 production build): shared 103 kB; most pages 122–149 kB; the note editor route is 268 kB (Tiptap + ProseMirror). Server-only code (Mongoose, Argon2, crypto, Cloudinary SDK, docx) is excluded from client bundles by `server-only`.

## Not yet measured

No load tests were run. Before a wider rollout, measure p95 latency of document save and list endpoints against Atlas from the Vercel region in use.
