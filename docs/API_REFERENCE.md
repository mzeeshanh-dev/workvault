# API Reference (`/api/v1`)

All responses are JSON: `{ "success": true, "data": … }` (list endpoints add `pagination: { total, page, limit, totalPages }`) or `{ "success": false, "error": { "code", "message", "requestId", "details?" } }`. Every response is `Cache-Control: no-store`.

Authentication: HttpOnly cookies (browser) or `Authorization: Bearer <access token>`. Mutations with cookies must be same-origin (CSRF check). Access levels: **R** any member, **W** Owner/Admin/Member, **A** Owner/Admin, **S** Super Admin, **P** public, **U** any authenticated user (personal resource).

## Auth

| Method | Path | Access | Body / query | Notes |
|---|---|---|---|---|
| POST | `/auth/register` | P | `name, email, password, workspaceName?` | 201; sets cookies; 10/min/IP |
| POST | `/auth/login` | P | `email, password` | Sets cookies; 15/min/IP; lockout after 5 failures |
| POST | `/auth/refresh` | P (cookie) | — | Rotates cookies; 401 clears them |
| POST | `/auth/logout` | P (cookie) | — | Revokes session; clears cookies |
| GET | `/auth/me` | U | — | User, active workspace, memberships |
| GET | `/auth/sessions` | U | — | Active sessions (`current` flag) |
| DELETE | `/auth/sessions` | U | — | Revoke all other sessions |
| DELETE | `/auth/sessions/:id` | U | — | Revoke one of your sessions |

## Workspaces

| GET | `/workspaces` | U | | Memberships |
|---|---|---|---|---|
| POST | `/workspaces` | U | `name` | Creates workspace (caller = Owner) |
| POST | `/workspaces/switch` | U | `workspaceId` | Requires membership; reissues access token |

## Dashboard

| GET | `/dashboard` | R | | Real counts, recent documents, project activity, storage, 24 h AI usage |
|---|---|---|---|---|

## Projects

| Method | Path | Access | Body / query |
|---|---|---|---|
| GET | `/projects` | R | `status=current\|all\|planning\|active\|on_hold\|completed\|archived`, `search`, `page`, `limit≤100` |
| POST | `/projects` | W | `name, description?, status?, technologies?, objectives?, startDate?, endDate?` |
| GET | `/projects/:id` | R | Project + statistics |
| PATCH | `/projects/:id` | W | Any create field; `status: "archived"` archives |
| DELETE | `/projects/:id` | A | Permanent; returns `filesPendingCleanup` |
| GET | `/projects/:id/documents` | R | Same query as `/documents` |
| POST | `/projects/:id/files` | W | `filename, mimeType, size, folderId?` → `{ fileId, upload: { url, fields }, maxBytes }` |
| GET / POST | `/projects/:id/folders` | R / W | POST `{ name }` |

## Documents

| Method | Path | Access | Body / query |
|---|---|---|---|
| GET | `/documents` | R | `projectId?, status=active\|all\|draft\|published\|archived, type?, search?, page, limit` |
| POST | `/documents` | W | `projectId, title, type?, content?, status?` → 201 |
| GET | `/documents/:id` | R | Full document incl. `content`, `revision` |
| PATCH | `/documents/:id` | W | `expectedRevision` (required), `title?, type?, content?, status?, saveKind?: auto\|manual` → metadata; **409 `REVISION_CONFLICT`** if stale |
| DELETE | `/documents/:id` | W | Archive |
| GET | `/documents/:id/versions` | R | Version list |
| GET | `/documents/:id/versions/:n` | R | Snapshot with content |
| POST | `/documents/:id/versions/:n/restore` | W | `expectedRevision` |
| GET | `/documents/:id/export?format=docx\|md` | R | File download |

## Files

| GET | `/files` | R | `projectId?, folderId?=root\|<id>, search?, page, limit` (Vault listing) |
|---|---|---|---|
| GET | `/files/status` | R | `{ configured, maxBytes, allowedMimeTypes }` |
| POST | `/files/:id/finalize` | W (uploader) | `publicId, version, signature` |
| GET | `/files/:id/download` | R | `{ url, filename, expiresAt }` (5-minute signed URL) |
| DELETE | `/files/:id` | W (uploader or Owner/Admin) | `{ deleted, storageRemoved }` |

## Groq (personal to the user)

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/groq/credentials` | | Masked keys, state, connection status, models |
| POST | `/groq/credentials` | `apiKey, label?, organizationName?, preferredModel?` | 201 `{ credential, test }`; invalid keys rejected unsaved |
| PATCH | `/groq/credentials/:id` | `label?, isActive?, preferredModel?, organizationName?` | |
| DELETE | `/groq/credentials/:id` | | |
| POST | `/groq/credentials/:id/test` | | Real connection test |
| POST | `/groq/credentials/:id/models` | | Refresh model list |
| PATCH | `/groq/quota-groups/:id` | `requestsPerMinute?, requestsPerDay?, tokensPerMinute?, tokensPerDay?` (number or null) | Configured limits |
| GET | `/groq/metrics` | | Usage overview |

## AI writing

| POST | `/ai/writing` | W | `documentId, action, text (≤8000 chars)` → `{ action, original, proposal, model, usage }` (nothing persisted); 20/min/user |
|---|---|---|---|

## Admin

| GET | `/admin/users` | S | `search?, page` |
|---|---|---|---|
| PATCH | `/admin/users/:id` | S | `status: active\|suspended` (suspension revokes sessions) |

## Common error codes

`VALIDATION_ERROR`, `INVALID_JSON`, `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `SESSION_REVOKED`, `TOKEN_COMPROMISED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_LOCKED`, `CSRF_REJECTED`, `WORKSPACE_ACCESS_DENIED`, `WORKSPACE_MEMBER_REQUIRED`, `*_NOT_FOUND`, `REVISION_CONFLICT`, `RATE_LIMIT_EXCEEDED`, `STORAGE_NOT_CONFIGURED`, `FILE_TOO_LARGE`, `INVALID_UPLOAD_SIGNATURE`, `NO_GROQ_CREDENTIALS`, `GROQ_QUOTA_EXHAUSTED`, `GROQ_RATE_LIMITED`, `GROQ_MODEL_UNAVAILABLE`, `GROQ_BAD_REQUEST`, `GROQ_PROVIDER_ERROR`, `GROQ_UNREACHABLE`, `AI_INVALID_OUTPUT`, `AI_OUTPUT_TRUNCATED`, `SELECTION_TOO_LONG`.
