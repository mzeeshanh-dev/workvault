# Document Deletion Lifecycle

Deleting an uploaded document must remove the Cloudinary asset **and** everything extracted from it, and the assistant must stop using it immediately — even though MongoDB and Cloudinary share no transaction. Code: `src/modules/files/file-deletion.service.ts`.

## State machine

```
active ──(request)──► deletion_pending ──(Cloudinary destroy: ok | not found)──► storage_deleted ──(delete chunks + knowledge)──► deleted
```

| Step | What happens | On failure |
|---|---|---|
| Request (`DELETE /files/:id`) | Auth + workspace scope + own-or-admin check; atomic `active → deletion_pending` with `deletion.requestedAt/requestedBy` | — |
| Hidden immediately | Library lists only `lifecycle: active`; every assistant retrieval of knowledge/passages joins against active files, so pending-deletion knowledge is never returned (no second write needed) | — |
| Cloudinary | `destroy(publicId, resource_type, type: authenticated, invalidate)`; `"not found"` = already gone (idempotent) → `storage_deleted` | state stays `deletion_pending`, `deletion.lastError`, `attempts++`; response `completed: false` with the error |
| Database cleanup | `DocumentChunk` and `KnowledgeItem` with this `fileId` deleted → `deleted`; ingestion state cleared; audit log entry | state stays `storage_deleted`; a retry only redoes the cleanup — the asset is not destroyed twice |

The `File` document is kept as a tombstone (`lifecycle: deleted`) for auditability; it is invisible to every API.

Only records **owned by** the file are removed. Progress entries and notes that mention the same subject are untouched (tested). Knowledge items have exactly one source, so nothing supported by another document can be lost.

## Retries

- **User:** the library shows "Deletion not finished … Retry deletion" (`POST /files/:id/deletion`).
- **Automatic:** the maintenance cron advances every file in `deletion_pending` / `storage_deleted` (idle ≥ 15 s), and moves never-finalized uploads older than their 1-hour window into the lifecycle.
- Every step is conditional on the current state, so concurrent retries cannot corrupt it.

The API never reports success early: `completed: true` only when the state reached `deleted`.

## Project deletion

`DELETE /projects/:id` moves all of the project's active files into the lifecycle, advances up to 50 in the request and reports `filesPendingCleanup`; the cron finishes the rest.

## Tests

`tests/integration/documents-ingestion.test.ts`: full deletion (asset + chunks + knowledge removed, entries kept, 404 afterwards); Cloudinary failure (hidden from search and library, metadata retained, attempts recorded, retry completes); already-missing asset; database cleanup failure after Cloudinary deletion (resumes without a second destroy); cross-tenant delete/retry attempts (404, file untouched). E2E: delete from the library → 404 and no longer cited by Ask AI.
