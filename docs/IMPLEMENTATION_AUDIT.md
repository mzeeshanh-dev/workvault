# WorkVault — Implementation Audit

Audit date: 2026-11-02. Baseline: commit `fd137ed` plus uncommitted trailing-newline changes to 19 files (no functional changes, preserved).

This document records the repository **as found**, before this iteration's changes. The "Resolution" column was filled in after the work was done; see `QA_VERIFICATION_REPORT.md` for evidence.

Classification legend:

| Code | Meaning |
|---|---|
| ✅ VERIFIED | Fully implemented and verified |
| 🟡 IMPROVE | Implemented but requires improvements |
| 🟠 PARTIAL | Partially implemented |
| 🔴 BROKEN | Broken |
| ⚫ MISSING | Missing |
| ➖ N/A | Not applicable to current scope |

## 1. Tooling and build

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| `npm run typecheck` | ✅ VERIFIED | Passed on baseline (strict mode). | Still passes. |
| `npm run lint` | 🔴 BROKEN | No ESLint config; `next lint` stops at an interactive "How would you like to configure ESLint?" prompt. | Added `.eslintrc.json` (`next/core-web-vitals` + `@typescript-eslint/no-explicit-any: error`). |
| `npm test` | 🟡 IMPROVE | 20 tests pass, but `tests/integration/document-persistence.test.ts` mocks every Mongoose call — it is a unit test mislabeled as integration. | Moved to `tests/unit/`; added real MongoDB integration tests. |
| `npm run admin:create`, `npm run db:ensure-indexes` | 🔴 BROKEN | Point to `scripts/*.ts`, which do not exist. | Scripts written. |
| `npm run workflow:dev` + `workflow@latest` dependency | 🔴 BROKEN / risk | Unused, unpinned `latest` dependency (supply-chain risk). | Removed. |
| Unused dependencies | 🟡 IMPROVE | Not imported anywhere: `mammoth`, `pdf-parse`, `xlsx` (RAG-era text extraction), `pdfkit`, `recharts`, `framer-motion`, `react-hook-form`, `@hookform/resolvers`, `date-fns`, `@tiptap/extension-code-block-lowlight`, `groq-sdk` (replaced, see §6). | Removed. |
| Playwright | ⚫ MISSING | Not installed; no browser tests. | Added with E2E suite. |
| Production build | 🟠 PARTIAL | Not verified by previous agent. | Verified (see QA report). |

## 2. Configuration and secrets

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| `.env.example` | 🟡 IMPROVE | Lists `REFRESH_TOKEN_ENCRYPTION_KEY`, `CRON_SECRET` (unused); no Cloudinary limits or Groq base settings. | Rewritten; documented in `ENVIRONMENT_VARIABLES.md`. |
| Secret fallbacks | 🔴 BROKEN (security) | `lib/security/tokens.ts` falls back to a hard-coded JWT secret and refresh pepper **in production too**. | `lib/config/env.ts` refuses missing or placeholder secrets in production. |
| Server-only boundaries | 🟠 PARTIAL | No `server-only` guard on crypto, DB or provider modules. | `import "server-only"` added to every infrastructure/secret module. |
| `NEXT_PUBLIC_*` exposure | ✅ VERIFIED | Only `NEXT_PUBLIC_APP_URL` and the Cloudinary cloud name are public. | Unchanged. |

## 3. Authentication and sessions

Files: `modules/auth/auth.service.ts`, `lib/security/*`, `app/api/v1/auth/*`, `providers/auth-provider.tsx`.

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| Registration | 🟡 IMPROVE | Works; no input schema validation (email format, name length). | Zod validation. |
| Login + lockout | 🟡 IMPROVE | Works; unknown-email path skips password hashing (timing-based user enumeration). | Dummy hash verification on unknown email. |
| Password hashing | ✅ VERIFIED | Argon2id (`@node-rs/argon2`, m=19 MiB, t=2) with scrypt fallback. | Unchanged. |
| Access token (JWT) | 🟡 IMPROVE | HS256, 10 min, issuer/audience validated. Secret fallback in production (see §2). | Secret enforcement. |
| Refresh token storage | ✅ VERIFIED | 32-byte opaque token; only an HMAC-SHA256 hash is stored. | Unchanged. |
| Refresh rotation atomicity | 🔴 BROKEN | `findOne` then `save()`: two concurrent refreshes both pass the lookup, the second overwrites the first's new hash, and the first client is left holding an orphaned token. | Single conditional `findOneAndUpdate`. |
| Replay detection | 🟠 PARTIAL | Only the immediately previous token is remembered; a token two rotations old is treated as merely "invalid", not as reuse. | Bounded history of retired hashes; any retired-token reuse revokes the session. |
| Client token refresh | 🔴 BROKEN | Nothing in the frontend calls `/api/v1/auth/refresh`; every user is effectively logged out after 10 minutes. | `lib/api/client.ts` single-flight refresh + retry. |
| Logout | 🔴 BROKEN | `cookies.delete()` uses path `/`, but the refresh cookie is scoped to `/api/v1/auth`, so it survives logout. Session is only revoked if the access token is still valid. | Cookies cleared with matching paths; session revoked via access **or** refresh token. |
| CSRF / Origin validation | 🔴 BROKEN | `validateOrigin` is called only on login and register. Every other cookie-authenticated mutation is unprotected. | Enforced centrally in the route wrapper for every non-GET request. |
| Session management UI/API | ⚫ MISSING | No list/revoke of sessions. | `GET/DELETE /api/v1/auth/sessions`. |
| Account suspension | 🟠 PARTIAL | Checked on each request; no way to suspend (no admin API). | Admin API + UI; suspension revokes sessions. |
| Super Admin isolation | 🔴 BROKEN (security) | `authenticateRequest` grants `WORKSPACE_OWNER` on **any** workspace to Super Admins; `workspaces/switch` lets them switch into any workspace. | Removed. Super Admins need real membership. |
| Rate limiting | 🟡 IMPROVE | In-memory per-instance (not shared across Vercel instances). | Kept as best-effort; documented. Account lockout (MongoDB) is the durable control. |

## 4. Workspaces and projects

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| Personal workspace on register | ✅ VERIFIED | `auth.service.ts` `register`. | Unchanged. |
| Workspace RBAC helpers | 🟡 IMPROVE | `requireWorkspaceMember/Admin` correct apart from the Super Admin bypass. | Bypass removed. |
| Workspace switch | 🟡 IMPROVE | Works; Super Admin bypass (above). | Fixed. |
| Project create/list | 🟡 IMPROVE | Works; search builds `new RegExp(userInput)` — regex injection / ReDoS. | Escaped regex, zod validation. |
| Project edit UI | ⚫ MISSING | API existed; no UI. | Edit dialog. |
| Project archive | ⚫ MISSING | `archived` status exists, no UI or default filtering. | Archive/unarchive. |
| Project delete | 🟡 IMPROVE | Cascades WorkLogs/Decisions; files only soft-deleted in DB, never removed from storage. | Cascade now covers versions and file cleanup. |

## 5. Documents, autosave and versioning

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| Structured JSON content | ✅ VERIFIED | Tiptap JSON in `ProjectDocument.content`. | Unchanged; shape is now validated server-side. |
| Plain-text preview | 🟡 IMPROVE | Server accepted client-supplied `plainText` (not authoritative). | Always derived server-side from JSON. |
| Editor features | 🟠 PARTIAL | H1–H3, bold, italic, lists, quote, code block, table, link, hr present. **Underline missing.** `useEditor` lacks `immediatelyRender: false` (SSR hydration warning). | Underline, table row/column controls, link validation. |
| Autosave lifecycle | 🟠 PARTIAL | Debounced (1.5 s); statuses present. Requests can overlap; an older response can mark the doc "saved" while newer edits are unsent. | Serialized save queue + edit counter. |
| Optimistic concurrency | ⚫ MISSING | No revision precondition; a second tab silently overwrites. | `expectedRevision` precondition → `409 REVISION_CONFLICT`. |
| Revision semantics | 🟡 IMPROVE | `revision` incremented on every PATCH; a version snapshot on every 5th autosave. | Versions are checkpoint-based (time + manual + restore), deduplicated by content hash. |
| Version history API | 🟠 PARTIAL | List only; the snapshot stores content but no title or preview; no UI. | Version detail, restore, history UI. |
| Search / filter | 🟡 IMPROVE | Unescaped regex; no type filter in UI; no pagination in UI. | Fixed. |
| Archive | ✅ VERIFIED | Soft archive via status. | Unarchive added. |
| Export (PDF/DOCX) | ⚫ MISSING | `docx`/`pdfkit` installed but unused; `Export` model unused. | DOCX + Markdown export implemented; PDF via browser print (documented). |

## 6. Groq

Files: `modules/groq/groq.service.ts`, `app/api/v1/groq/*`, `infrastructure/database/models/{GroqCredential,QuotaGroup,GroqUsageEvent}.ts`.

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| Per-user credentials, encryption | 🟡 IMPROVE | AES-256-GCM, 12-byte random IV, auth tag, `version: "v1"`. No key rotation path; `REFRESH_TOKEN_ENCRYPTION_KEY` silently used as fallback. | Keyring with key IDs + rotation script. |
| Masking | 🟡 IMPROVE | `gsk_••••abcd` — fine. | Format `gsk_****************abcd`. |
| Add credential | 🟡 IMPROVE | Sends a "ping" completion and **throws on any error**, including network errors and model errors. | Distinguishes invalid key vs other failures. |
| Connection test endpoint | ⚫ MISSING | Test only at creation. | `POST /api/v1/groq/credentials/:id/test`. |
| Model selection | 🔴 BROKEN | Hard-coded list includes `mixtral-8x7b-32768` (retired by Groq). No model discovery. | Models fetched from Groq `/models` per credential. |
| Rate-limit headers | 🔴 BROKEN | `QuotaGroup.providerLimits` fields exist but **nothing parses Groq headers**. The handoff claimed otherwise. | Parser for all `x-ratelimit-*` and `retry-after` headers. |
| 97% threshold | 🔴 BROKEN | Code exists but depends on header data that is never written, so it can never trigger. | Works on provider-reported and configured limits. |
| 429 handling | 🔴 BROKEN | Detects 429 by string-matching the message; fixed 60 s cooldown ignoring `retry-after`. `groq-sdk` also retries 429 internally (2×) before the app sees it. | Status-code based; `retry-after`/reset honoured; SDK replaced with a fetch client without hidden retries. |
| Routing | 🟡 IMPROVE | Random group/credential pick. | Most-headroom group, least-recently-used credential, bounded failover. |
| Usage tracking | 🟡 IMPROVE | Records tokens; estimated counters only ever increment (never windowed). Metrics are computed from the last 100 events only. | Windowed aggregations over `GroqUsageEvent`. |
| AI writing in editor | ⚫ MISSING | Only `work-logs/polish` (no UI, no CSRF, no input bound). | `POST /api/v1/ai/writing` + editor UI with preview/accept/reject. |
| Timeouts | ⚫ MISSING | None. | 25 s timeout via `AbortController`. |

## 7. Cloudinary / files

| Item | Status | Evidence | Resolution |
|---|---|---|---|
| Configuration | ⚫ MISSING | `cloudinary` package installed, never imported. | `infrastructure/storage/cloudinary.ts`. |
| Signed direct upload | ⚫ MISSING | — | Implemented. |
| Private delivery / temporary URLs | ⚫ MISSING | — | `authenticated` delivery + expiring `private_download_url`. |
| Metadata persistence | 🟠 PARTIAL | `File` / `Folder` models exist; `File` carries RAG fields (`extractionState`, `indexingState`) and a required `fileHash`. | Model cleaned up. |
| Delete / cleanup | ⚫ MISSING | — | Implemented with cleanup retry flag. |
| Vault UI | ⚫ MISSING | — | Project Files panel + Vault page. |

## 8. Out-of-scope or dead code found

| Item | Status | Resolution |
|---|---|---|
| `FileExtraction` model, `File.extractionState/indexingState`, `Job` model with `embedding_generation` | ➖ N/A (RAG remnants) | Removed. |
| `Export` model (async export jobs) | ➖ N/A (unused) | Removed; export is synchronous. |
| Work logs (`modules/work-logs`, `app/api/v1/work-logs/*`, `WorkLog`, `Decision`) | ➖ N/A | No UI; outside this iteration's scope; `polish` endpoint had no CSRF or input bound. Removed — superseded by the editor's "Progress summary" AI action. Recoverable from git history (`fd137ed`). |

## 9. UI

| Screen | Status | Notes |
|---|---|---|
| Login / Register | 🟡 IMPROVE | Functional; no client validation hints. |
| Dashboard | 🔴 BROKEN (data) | "Active Projects" shows `projects.length` of a `limit=5` query, "Documents" shows the length of a `limit=6` query; a "MongoDB Live" card is a hard-coded claim, not data. |
| Projects / Project detail | 🟡 IMPROVE | No edit/archive, `any` types, native `confirm()`. |
| Documents list | 🟡 IMPROVE | No type filter, no pagination, no debounce (one request per keystroke). |
| Editor | 🟠 PARTIAL | No history, no AI, no export, no conflict handling. |
| Settings / Groq | 🟠 PARTIAL | Add/delete only; no test, toggle, model list, usage dashboard. |
| Vault, Admin | ⚫ MISSING | — |
| Mobile | 🔴 BROKEN | Fixed 256 px sidebar with no collapse → horizontal overflow on phones. |

## 10. Priorities (as executed)

1. Security defects: CSRF coverage, Super Admin bypass, refresh atomicity, secret fallbacks, logout.
2. Session continuity (client refresh) — without it the app is unusable beyond 10 minutes.
3. Document concurrency, autosave correctness, versions + restore.
4. Groq: fetch client, header parsing, quota routing, connection test, model discovery, AI writing.
5. Cloudinary private files.
6. UI: dashboard data, responsive shell, editor, settings, vault, admin.
7. Tests (unit, MongoDB integration, Playwright E2E), lint, build, documentation.
