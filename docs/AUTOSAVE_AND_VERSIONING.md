# Autosave, Concurrency and Versioning

## Server: optimistic concurrency

`PATCH /api/v1/documents/:id` requires `expectedRevision`. The update is a single conditional write:

```ts
ProjectDocument.findOneAndUpdate(
  { _id, workspaceId, revision: expectedRevision },
  { $set: changes, $inc: { revision: 1 } },
  { new: true }
)
```

If no document matches, the server answers **409 `REVISION_CONFLICT`** with `details.currentRevision`. Nothing is overwritten. Four simultaneous writers at the same revision produce exactly one success and three 409s (integration test).

The response returns only metadata (`revision`, `updatedAt`, `wordCount`, …). The editor never replaces its content with a save response.

## Client: `hooks/use-document-autosave.ts`

| Mechanism | Purpose |
|---|---|
| 1.2 s debounce after the last edit | No request per keystroke |
| At most one request in flight | Requests can never race each other |
| Each save sends the revision returned by the previous save | No false conflicts from our own saves |
| Edit counter (`editSeq`) vs. saved counter (`savedSeq`) | A response only shows "Saved" if no edits happened after that request was sent; otherwise another save follows immediately |
| Errors keep the editor content; automatic retry after 8 s; "Retry now" button | Failed saves lose nothing |
| 409 → state `conflict`, autosave paused, editor read-only | The user decides: copy their text, or load the latest version |
| `beforeunload` + in-app link guard + `keepalive` save on unmount | Leaving with unsaved changes is warned about |
| Ctrl/Cmd + S | Manual save that also creates a version |

Lifecycle: `saved → unsaved → saving → saved`, or `→ error → (retry) → saving`, or `→ conflict`.

## Versions

`DocumentVersion` snapshots store the title, full JSON, a preview, word count, the revision, the author and a reason.

**When a snapshot is taken**

| Trigger | Reason |
|---|---|
| Document created | `created` |
| Manual save (button / Ctrl+S) | `manual` |
| Autosave when ≥ 10 minutes have passed since the last snapshot | `checkpoint` |
| Before a restore, if the current state is not already snapshotted | `before_restore` |
| After a restore | `restore` |

A SHA-256 hash of title+content is compared with the last snapshot, so identical content is never snapshotted twice in a row. Version numbers are sequential per document and protected by a unique index (allocation retries on collision). Snapshot bookkeeping updates use `timestamps: false` and do not bump `revision`, so they never cause conflicts.

**Restore** (`POST /documents/:id/versions/:n/restore` with `expectedRevision`): the UI first flushes pending edits, then restores against the latest revision. The current state is snapshotted first, so a restore can be undone from history.

## Verified

- Integration: stale revision → 409 without overwrite; 4-way race; 6 autosaves → no extra versions; manual save → version; identical manual save → no duplicate; checkpoint after interval; list/detail/restore with `before_restore` + `restore`; stale restore → 409.
- E2E (real browser): autosave then reload persists content; network failure → "Save failed" with content intact → retry → saved → reload persists; two tabs editing → second tab enters conflict and the server keeps the first tab's content.
