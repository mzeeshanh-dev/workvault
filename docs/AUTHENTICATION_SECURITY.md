# Authentication and Security

## Tokens

| | Access token | Refresh token |
|---|---|---|
| Format | JWT HS256 (`jose`), `iss`/`aud` validated, `alg` pinned | 32 random bytes, base64url, opaque |
| Lifetime | 10 minutes | 30 days |
| Cookie | `wv_access_token`, HttpOnly, SameSite=Lax, Secure in production, `Path=/` | `wv_refresh_token`, HttpOnly, SameSite=Lax, Secure in production, `Path=/api/v1/auth` |
| Stored server-side | No (stateless), but the session it names is checked on every request | Only `HMAC-SHA256(token, REFRESH_TOKEN_PEPPER)` |

Nothing token-related is readable by JavaScript or stored in localStorage. The refresh token is read only from its cookie (the old body fallback was removed).

## Per-request verification (`lib/security/auth-context.ts`)

1. Verify the JWT signature, issuer, audience and expiry (`TOKEN_EXPIRED` vs `INVALID_TOKEN`).
2. Load the session: must exist, not be revoked, not be expired, and belong to the token's user.
3. Load the user: must exist and not be suspended.
4. Resolve the active workspace from the **database** (`user.activeWorkspaceId`) and require a `WorkspaceMember` row.

**Super Admins have no implicit workspace access.** The previous implementation granted `WORKSPACE_OWNER` on any workspace to Super Admins; that was removed. Super Admin only unlocks `/api/v1/admin/*` (list accounts, suspend/reactivate), which exposes no workspace content.

## Refresh rotation (`AuthService.rotateRefreshToken`)

1. Look up the session whose current hash matches the presented token.
2. Sign the new pair, then swap atomically with `findOneAndUpdate({ _id, refreshTokenHash: presented, isRevoked: false }, …)`. Only one concurrent request can win this precondition.
3. The winner stores the encrypted new pair as `replacementEncrypted` with a 15-second `graceExpiresAt`, and pushes the old hash into `retiredTokenHashes` (last 50).
4. A request that lost the race, or a retry with the same token within 15 s, receives the same replacement pair, so parallel tabs stay signed in.
5. Any retired token presented outside the grace window → theft assumed → the whole token family is revoked (`REFRESH_TOKEN_REUSE_DETECTED`) and `TOKEN_COMPROMISED` is returned.

Accepted trade-off: a stolen token used within the 15 s grace window receives the same pair as the legitimate client.

## Browser side

`lib/api/client.ts`: on a 401 with `TOKEN_EXPIRED` / `UNAUTHENTICATED` / `INVALID_TOKEN`, one shared refresh request runs (all concurrent calls wait on it), then each call is retried once. If refresh fails, `workvault:session-expired` is dispatched, the TanStack cache is cleared and the user is sent to `/login?next=…` (same-site paths only; open redirects are rejected).

## Logout and sessions

- `POST /auth/logout` revokes the session identified by the access token **or** the refresh cookie (works after the access token has expired) and expires both cookies with their original paths. The old implementation left the path-scoped refresh cookie in place.
- `GET /auth/sessions` lists active sessions; `DELETE /auth/sessions/:id` revokes one; `DELETE /auth/sessions` revokes all others.
- Suspension (`PATCH /admin/users/:id`) revokes every session immediately. Admins cannot suspend themselves or other Super Admins.

## Passwords and login

- Argon2id (`@node-rs/argon2`, m = 19 MiB, t = 2, p = 1); scrypt verification kept for legacy hashes.
- 8–128 characters (zod).
- 5 failures → 15-minute lockout (stored in MongoDB, so it holds across serverless instances).
- Unknown emails run a dummy hash verification, so timing does not reveal registered emails; suspended accounts are reported only after a correct password.
- Rate limits are **durable and shared across serverless instances** (`lib/security/rate-limit.ts`: fixed-window counters in the MongoDB `ratelimitbuckets` collection, one atomic `$inc` upsert per request, TTL cleanup). Per IP: login 20 / 15 min, register 10 / hour, refresh 60 / min. Per user: AI actions 30 / min, Ask AI 12 / min, Groq key add/test 10 / min, uploads 30 / min, exports 20 / min. Policies are declared once in `RATE_LIMITS` and attached with `authedRoute(..., { rateLimit })`.

## CSRF (`lib/security/csrf.ts`)

Applied centrally to every non-GET request, public or authenticated:
- `Sec-Fetch-Site: cross-site` → rejected.
- `Origin` (or `Referer`) must match `Host`, `X-Forwarded-Host` or `NEXT_PUBLIC_APP_URL`.
- No `Origin`/`Referer` is only allowed without auth cookies (e.g. Bearer API clients).

Combined with SameSite=Lax cookies. Previously only login and register were checked.

## Authorization matrix

| Role | Read | Create projects, entries, notes; upload | Edit/delete **own** entries and files | Edit/delete **anyone's** entries and files | Delete projects |
|---|---|---|---|---|---|
| VIEWER | ✓ | ✗ | ✗ | ✗ | ✗ |
| MEMBER | ✓ | ✓ | ✓ | ✗ | ✗ |
| WORKSPACE_ADMIN / OWNER | ✓ | ✓ | ✓ | ✓ | ✓ |

Groq credentials, AI usage and assistant conversations are personal to the user, not the workspace.

### Tenant scoping

Every tenant-scoped service receives an `AccessScope` (`lib/security/access-scope.ts`) built by `scopeFrom(auth)` from the verified session — never from request parameters — and every query includes its `workspaceId` (and, for the assistant, the server-resolved project list). Records from another workspace are reported as **404** (indistinguishable from "does not exist"). `assertCanModify(scope, ownerId)` enforces the own-vs-anyone rule above. The assistant's tools receive the scope from the server; the model can only narrow it to a project already in scope (`tests/integration/isolation.test.ts`, `tests/integration/assistant.test.ts`).

## Other controls

- Input validation with zod on every body and query; ObjectIds validated (400, not 500).
- User search input is regex-escaped (prevents regex injection / ReDoS).
- Secrets: `lib/config/env.ts` refuses missing or placeholder secrets when `NODE_ENV=production` (the old code silently used hard-coded fallbacks).
- `Cache-Control: no-store` on every API response and download; all API routes `force-dynamic`.
- Security headers on every response (`next.config.mjs`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`, `Cross-Origin-Opener-Policy`; `X-Powered-By` removed; the image optimizer is disabled (not used). A Content-Security-Policy is **not** set yet (Next.js inline scripts need nonces) — see the known issues in [QA_VERIFICATION_REPORT.md](QA_VERIFICATION_REPORT.md).
- JSON bodies are capped at 256 KB before parsing (`readJson`), bounding validation work.
- CSV exports neutralize spreadsheet formulas (`=`, `+`, `-`, `@` prefixes).
- Audit log entries for registration, login, project/document/file changes, suspensions.
- Link insertion in the editor accepts only `http`, `https` and `mailto`; AI output is inserted as text nodes, never HTML.

## Verified by tests

`tests/integration/auth.test.ts` (21 tests against real MongoDB through the real route handlers) covers: cookie attributes, hash-only storage, Argon2id, validation, timing-equal failures, lockout, unauthenticated access, expired and forged tokens, CSRF rejection, rotation, 5-way concurrent refresh (exactly one rotation), duplicate refresh within grace, reuse detection (1 and 2+ rotations old), unknown tokens, logout (including path-scoped cookie removal and expired access token), session listing/revocation, cross-user revocation attempt, suspension, non-admin admin access, and the Super Admin workspace boundary. E2E covers transparent refresh in a real browser.
