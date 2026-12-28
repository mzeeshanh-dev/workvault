# API Reference (`/api/v1`)

All responses are JSON: `{ "success": true, "data": … }` (list endpoints add `pagination: { total, page, limit, totalPages }`) or `{ "success": false, "error": { "code", "message", "requestId", "details?" } }`. Every response and download is `Cache-Control: no-store`. JSON bodies are limited to 256 KB.

Authentication: HttpOnly cookies (browser) or `Authorization: Bearer <access token>`. Mutations with cookies must be same-origin (CSRF check). Access levels: **R** any member, **W** Owner/Admin/Member, **A** Owner/Admin, **S** Super Admin, **P** public, **U** any authenticated user (personal resource). "Own" = the record's creator or a workspace Owner/Admin. IDs from another workspace return **404**; malformed IDs return **400**. Rate limits are durable (MongoDB) and return **429** with `Retry-After`.

> Naming: `/documents` is the **notes** API (rich-text Tiptap documents written in WorkVault, UI at `/notes`); **uploaded files** are `/files` (UI at `/documents`).

## Auth

| Method | Path | Access | Body / query | Notes |
|---|---|---|---|---|
| POST | `/auth/register` | P | `name, email, password, workspaceName?, timezone?` | 201; sets cookies; 10/h/IP |
| POST | `/auth/login` | P | `email, password` | 20/15 min/IP; lockout after 5 failures |
| POST | `/auth/refresh` | P (cookie) | — | Rotates cookies; reuse detection; 401 clears them |
| POST | `/auth/logout` | P (cookie) | — | Revokes session |
| GET | `/auth/session` | P | — | `{ present }`: whether a session cookie exists. Verifies nothing and returns no identity. Public pages call it so signed-out visitors skip `/auth/me` and its 401 |
| GET | `/auth/me` | U | — | User (incl. `timezone`), active workspace, memberships |
| PATCH | `/auth/me` | U | `name?, timezone?` (IANA) | Time zone drives work dates and report ranges |
| GET / DELETE | `/auth/sessions` | U | — | List sessions / revoke all others |
| DELETE | `/auth/sessions/:id` | U | — | Revoke one of your sessions |

## Workspaces, dashboard, projects

| Method | Path | Access | Body / query |
|---|---|---|---|
| GET / POST | `/workspaces` | U | POST `name` |
| POST | `/workspaces/switch` | U | `workspaceId` (membership required) |
| GET | `/dashboard` | R | today/week/month counts, 30-day timeline, recent activity, open items, accomplishments, uploads, pending processing, AI usage |
| GET | `/projects` | R | `status=current\|all\|…, search, page, limit≤100` → includes `entryCount, lastWorkDate, fileCount, documentCount` |
| POST | `/projects` | W | `name, description?, status?, technologies?, repositoryUrl?, deploymentUrl?, objectives?, startDate?, endDate?` |
| GET / PATCH | `/projects/:id` | R / W | PATCH any create field (`""` clears a URL); `status: "archived"` archives |
| DELETE | `/projects/:id` | A | Deletes entries, notes, files (via the deletion lifecycle) → `{ filesDeleted, filesPendingCleanup }` |
| GET | `/projects/:id/context-export` | R | Markdown brief for AI coding agents (`?inline=1` → JSON) |
| POST | `/projects/:id/files` | W | `filename, size, folderId?, checksum?` → `{ fileId, upload: { url, fields }, maxBytes }`; 409 `DUPLICATE_FILE` |
| GET / POST | `/projects/:id/folders` | R / W | POST `{ name }` |
| GET | `/projects/:id/documents` | R | Notes of the project |

## Daily progress

| Method | Path | Access | Body / query | Notes |
|---|---|---|---|---|
| GET | `/progress-entries` | R | `projectId?, from?, to?, q?, tag?, moduleName?, enrichment?, page, limit` | Newest work date first |
| POST | `/progress-entries` | W | `projectId, originalInput (3–12 000), workDate?, tags?, idempotencyKey?, enrich?=true, moduleName?, sameDay?=merge\|replace\|separate` | 201 `{ entry, replayed:false, sameDay:null }`; when the author already has an entry for that project, module and day: 200 with `sameDay: { action: merged\|replaced\|unchanged, added, duplicates }`. A replayed key returns 200 with the same entry. Saved even if AI fails (`enrichment.status: failed`) |
| GET | `/progress-entries/same-day` | R | `projectId, workDate, moduleName?` | The caller's entry a new note would merge into, or `null` |
| GET | `/progress-entries/:id` | R | | |
| PATCH | `/progress-entries/:id` | W (own) | `expectedRevision, originalInput?, workDate?, tags?, projectId?` | Snapshot + re-enrichment; **409 `REVISION_CONFLICT`** |
| DELETE | `/progress-entries/:id` | W (own) | | Entry + its history |
| POST | `/progress-entries/:id/enrich` | W (own) | `force?` | Retry / regenerate AI → `{ outcome, entry }` |
| GET | `/progress-entries/:id/versions` | R | | Previous revisions |

## Uploaded documents (files)

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/files` | R | `projectId?, folderId?, search?, ingestion?, page, limit` — active, verified files only |
| GET | `/files/status` | R | `{ configured, maxBytes, acceptedExtensions }` |
| POST | `/files/:id/finalize` | W (uploader) | `publicId, version, signature` — verifies Cloudinary signature and real size |
| POST | `/files/:id/ingest` | W | `retry?` — extraction + knowledge → `{ outcome: completed\|no_text\|duplicate\|not_applicable\|busy\|failed, file }` |
| GET | `/files/:id` | R | Metadata + ingestion state |
| GET | `/files/:id/download` | R | `{ url, filename, expiresAt }` (5-minute signed URL) |
| DELETE | `/files/:id` | W (own) | `{ fileId, state, completed, storageRemoved, error? }` — see [DOCUMENT_DELETION_LIFECYCLE.md](DOCUMENT_DELETION_LIFECYCLE.md) |
| POST | `/files/:id/deletion` | W (own) | Retry an unfinished deletion |

## Ask AI

| Method | Path | Access | Body | Notes |
|---|---|---|---|---|
| POST | `/assistant/ask` | R | `question (≤2000), projectIds? (empty = all), conversationId?, mode?: records\|interview` | `{ conversationId, message: { content, sources[], insufficient, toolsUsed[] } }`; 12/min/user |
| GET | `/assistant/conversations` | U | | Your conversations in the active workspace |
| GET / DELETE | `/assistant/conversations/:id` | U | | |

## Reports

| Method | Path | Access | Query |
|---|---|---|---|
| GET | `/reports` | R | `projectId?, moduleName?, from, to (≤400 days), grouping=daily\|weekly\|monthly, format=pdf\|docx\|csv\|md\|json, orientation=landscape\|portrait, preparedFor?, coverLetter=true` (json = preview data) |

## Notes (rich text), templates, AI writing

| Method | Path | Access | Body / query |
|---|---|---|---|
| GET / POST | `/documents` | R / W | list: `projectId?, category?, status, type?, search?, page`; create: `projectId, title, templateId?, …` |
| GET / PATCH / DELETE | `/documents/:id` | R / W | PATCH requires `expectedRevision` (409 on conflict); DELETE archives |
| GET | `/documents/:id/versions`, `/documents/:id/versions/:n` | R | |
| POST | `/documents/:id/versions/:n/restore` | W | `expectedRevision` |
| GET | `/documents/:id/export?format=docx\|md` | R | |
| GET / POST | `/templates` | R / W | |
| PATCH / DELETE | `/templates/:id` | W | |
| POST | `/templates/parse` | W | multipart `.docx/.md/.txt` → section outline |
| POST | `/ai/writing` | W | `documentId, action, text` → proposal (nothing persisted) |
| POST | `/ai/document-structure` | W | `documentId, text` → proposed sections |

## Groq (personal to the user)

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/groq/credentials` | | Masked keys, state (`ACTIVE\|NEAR_LIMIT\|COOLDOWN\|INVALID\|DISABLED`), `resumeAt`, `cooldownReason` |
| POST | `/groq/credentials` | `apiKey, label?, organizationName?, preferredModel?` | 201 `{ credential, test }`; rejected keys are never stored |
| PATCH / DELETE | `/groq/credentials/:id` | `label?, isActive?, preferredModel?, organizationName?` | |
| POST | `/groq/credentials/:id/test` | | Real connection test; success clears cooldown/invalid state |
| POST | `/groq/credentials/:id/models` | | Refresh model list |
| PATCH | `/groq/quota-groups/:id` | `requestsPerMinute?, requestsPerDay?, tokensPerMinute?, tokensPerDay?` | Configured limits for the 97% rule |
| GET | `/groq/metrics` | | Usage overview (`rotation: "round_robin"`) |

## Admin and internal

| Method | Path | Access | Notes |
|---|---|---|---|
| GET | `/admin/overview` | S | `days=30` — totals and daily series |
| GET | `/admin/users` | S | `search?, status?, role?, page` — with project/entry counts |
| GET | `/admin/users/:id` | S | Workspaces, counts, key health (no values), AI usage, sessions, activity |
| PATCH | `/admin/users/:id` | S | `status?: active\|suspended`, `systemRole?: SUPER_ADMIN\|USER` (not self; last admin protected; revokes sessions) |
| DELETE | `/admin/users/:id/sessions` | S | Sign the user out everywhere |
| GET | `/admin/activity` | S | `action?, userId?, q?, page` — audit trail |
| GET | `/admin/traffic` | S | `days=30` — page views, visits, top pages, referrers, devices |
| GET | `/admin/ai-usage` | S | `days=30` — Groq usage across users |
| GET | `/admin/logs` | S | `level?, q?, page` — persisted warnings/errors |
| POST | `/admin/assistant` | S | `question, history[]` — ops assistant (admin's own Groq keys) |
| POST | `/telemetry/page-view` | public | `path, sessionId, referrer?` — first-party page view (IDs stripped, no IP) |
| GET | `/internal/maintenance` | `Authorization: Bearer $CRON_SECRET` | Vercel Cron target; 503 when `CRON_SECRET` is unset |

## Common error codes

`VALIDATION_ERROR`, `INVALID_JSON`, `BODY_TOO_LARGE`, `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `TOKEN_COMPROMISED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_LOCKED`, `CSRF_REJECTED`, `WORKSPACE_ACCESS_DENIED`, `WORKSPACE_MEMBER_REQUIRED`, `NOT_RECORD_OWNER`, `*_NOT_FOUND`, `REVISION_CONFLICT`, `RATE_LIMIT_EXCEEDED`, `DUPLICATE_FILE`, `STORAGE_NOT_CONFIGURED`, `FILE_TOO_LARGE`, `INVALID_UPLOAD_SIGNATURE`, `INGESTION_IN_PROGRESS`, `NO_GROQ_CREDENTIALS`, `GROQ_ALL_KEYS_UNAVAILABLE`, `GROQ_RATE_LIMITED`, `GROQ_INVALID_KEY`, `GROQ_FORBIDDEN`, `GROQ_MODEL_UNAVAILABLE`, `GROQ_BAD_REQUEST`, `GROQ_TOOL_USE_FAILED`, `GROQ_PROVIDER_ERROR`, `GROQ_UNREACHABLE`, `AI_INVALID_OUTPUT`, `AI_OUTPUT_TRUNCATED`, `CRON_UNAUTHORIZED`.
