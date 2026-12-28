# Daily Progress Capture

The core workflow: pick a project, write what you worked on in your own words, save. Code: `src/modules/progress/` (`progress-entry.service.ts`, `progress-enrichment.service.ts`, `progress-entry.schemas.ts`), UI `src/components/progress/`, pages `/progress` and `/progress/[id]`.

## Saving (`POST /api/v1/progress-entries`)

1. Auth, write role, per-user AI rate limit; project must belong to the active workspace.
2. Validation: 3–12 000 characters, any language (English, Urdu, Roman Urdu, mixed — stored exactly as typed); work date `YYYY-MM-DD`, not in the future; up to 15 tags (lower-cased, de-duplicated).
3. **Idempotency:** the composer sends one random `idempotencyKey` per submission and keeps it until a save is confirmed. A retry, double-click or network replay with the same key returns the existing entry (`replayed: true`, HTTP 200). Enforced by a unique partial index `{createdBy, idempotencyKey}`, including concurrent duplicates.
4. **Dates:** `workDate` defaults to today in the user's configured IANA time zone (Settings → Account; set from the browser at registration). `occurredAt` is the save instant for today, or local noon of the chosen day for past days; stored in UTC. The entry keeps its `timezone`.
5. The original note is **saved first**. Only then does enrichment run.

## AI enrichment

`ProgressEnrichmentService.enrich` claims the entry with an atomic lease (`processing`, 90 s), calls Groq through the round-robin gateway with the enrichment prompt, and validates the output with `insightsSchema`:

- summary (required), description, `workItems[{text, status}]` where status is `implemented | in_progress | investigated | planned | unresolved` — the prompt forbids upgrading "reviewed/checked/discussed" to implemented;
- lists: accomplishments, features implemented, bugs fixed, problems investigated, solutions applied, modules, APIs/services, technologies, database changes, decisions, blockers, pending work, follow-ups, keywords. Invalid list items are dropped individually; a missing summary makes the whole output unusable.

Insights are written only if the entry's revision did not change during the call. On any failure (no key, all keys cooling down, timeout, invalid JSON, truncated output) the entry stays saved with `enrichment.status = failed` plus the reason — it is never shown as structured. "Saved without AI" (`skipped`) is available with the checkbox.

Retry: the **Retry AI** button (`POST /:id/enrich`), "Regenerate" (`force: true`) on the entry page, and the maintenance cron (pending/failed entries, up to 5 automatic attempts, 60 s back-off, expired leases).

## Editing and history

`PATCH /:id` requires `expectedRevision`. The previous text, date, tags and summary are stored as a `ProgressEntryVersion`, the revision is incremented atomically, and changed text is enriched again. A stale revision (or a concurrent edit of the same revision) returns **409 `REVISION_CONFLICT`**; exactly one of two concurrent edits wins (tested). Members can edit/delete their own entries; Owners/Admins anyone's; Viewers read only.

## Timeline and search

`GET /progress-entries` filters by project, date range, tag, enrichment status and full text (`q`, MongoDB text index over original note, tags and all AI fields; regex fallback if the index is missing). Sorted by work date, then creation time, then id (stable pagination). The entry page always shows the original note, and the AI view is labelled as an interpretation, with model name and edit history.

## Tests

`tests/integration/progress.test.ts` (13): enrichment and prompt content, idempotent concurrent replays, multilingual input preserved, Groq failure → saved + retry, invalid AI output and missing keys never marked enriched, validation, time-zone work dates, settings time-zone change, edit history + 409, concurrent edits, delete, timeline filters/search, maintenance retry. Unit: schema tolerance, search text, time-zone math. E2E: capture → structured; AI failure → saved → retry after adding a key.

## Same-day merge and modules

- The composer preselects **today** (browser local date) with one-click Today / Yesterday chips,
  and remembers the last project and, per project, the last module.
- When a project has **modules** (set when the project is created or edited), the composer asks
  which module the work belongs to (or *General*). The module is validated against the project
  and stored as `moduleName`.
- One entry per author, project, module and day is the default. When that entry already exists
  the composer says so and the server **merges** (`sameDay: "merge"`, default): the note is split
  into statements, statements the existing text already contains (ignoring case, punctuation and
  small rewording) are skipped, new ones are appended in the user's own words, the previous text
  is kept as a version, and the whole merged note is re-structured by AI. `replace` swaps the text
  (old text kept as a version); `separate` saves a second entry. Re-sending the same note changes
  nothing and calls no AI. `GET /api/v1/progress-entries/same-day` returns the entry a note would
  merge into.

## Weak models

If a key's model is a small model (for example `allam-2-7b`), JSON enrichment and tool calling
are routed to the best capable model the key can use (`src/modules/groq/model-catalog.ts`), and a
`tool calling is not supported` 400 is retried once on the same key with a capable model. The
validator also recovers output such as an empty `summary` (built from the model's own description
or work items), list items sent as `{ "text": ... }`, `<think>` blocks and fenced JSON. Output with
no usable content is still rejected.

## First-person narration

A progress entry is the author's own account, so every AI-written field reads in the first person: "I fixed…", "I added…", never "the developer did…".

- The enrichment prompt requires first person for the summary, description, work items and every list.
- `src/lib/text/first-person.ts` (`toFirstPerson`, `firstPersonInsights`) also rewrites "the developer" / "this developer" into I / my / me. This catches slips in new model output (inside `insightsSchema`) and entries structured before the rule, wherever insights are shown (`toEntryView`) or exported (reports).
- Only references to the author are rewritten. "The user" (an app's users), "the author" (often a data field) and compound nouns such as "the developer portal" are left alone, and so is the original note, which is never changed.
- Tests: `tests/unit/first-person.test.ts`.
