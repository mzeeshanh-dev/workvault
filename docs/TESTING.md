# Testing

| Command | What runs | External services |
|---|---|---|
| `npm run test:unit` | `tests/unit` — pure logic, real file parsers | None |
| `npm run test:integration` | `tests/integration` — real route handlers and services against **real MongoDB** | MongoDB required; Groq and Cloudinary **mocked** |
| `npm test` | Both | MongoDB required |
| `npm run test:e2e` | Playwright (Chromium) against a **production build** (`next start`) | MongoDB required; Groq and Cloudinary **mocked** by `tests/e2e/mock-services.mjs` |

## Suites

**Unit (89)** — `security` (encryption, key rotation, JWT, passwords, CSRF, regex escaping), `groq-rotation` (round-robin ordering, skipping, recovery, error classification incl. 403, cooldown math, 97% rule, header parsing), `ingestion` (extension vs bytes, UTF-8, ZIP-bomb rejection, real generated PDF/DOCX/XLSX extraction with locations, scanned/corrupt PDFs, CSV/Markdown/text, chunking, provenance rules, batching), `progress-and-reports` (input and AI-output validation, multilingual input, search text, DST-aware time-zone math, report grouping/range rules, CSV formula injection, Markdown escaping, PDF character safety, citation registry, keyword extraction), `tiptap`, `templates-and-documenter`, `storage-and-ai` (real Cloudinary SDK signing, no network).

**Integration (114)** — every file uses its own `workvault_test_*` database (dropped before/after):

| File | Tests | Covers |
|---|---|---|
| `auth` | 21 | cookies, hashing, lockout, CSRF, rotation, concurrent refresh, reuse detection, logout, sessions, suspension, Super Admin boundary |
| `documents` | 20 | projects, notes, autosave conflicts, versions, exports, viewer role, tenant isolation, dashboard |
| `progress` | 13 | capture + enrichment, idempotency (concurrent), multilingual, AI failure + retry, invalid AI output, missing keys, validation, time zones, edit history + 409, concurrent edits, search, maintenance retry |
| `groq` | 13 | encryption/masking, owner isolation, round-robin 1→2→3→4→1→2, concurrency across instances, disabled keys, per-user rotation, 429/401/403/5xx/network, all-unavailable, bounded attempts, usage records without secrets |
| `documents-ingestion` | 15 | upload validation, server-generated ids, forged signatures, duplicates, PDF/DOCX/XLSX ingestion + knowledge classification, scanned PDF, disguised files, idempotent re-ingestion, download failure + retry, signed downloads, the full deletion lifecycle incl. Cloudinary failure, missing asset, DB cleanup failure, cross-tenant attempts |
| `assistant` | 10 | real tool-call loop and citations, invented citations removed, project scope, All Projects, malformed/unknown/injected tool calls, loop bounds, prompt injection, interview mode, tool fallback, conversation privacy |
| `isolation` | 7 | two users, IDOR on projects, entries, files, keys, reports, context export, dashboard; malformed ids; unauthenticated access |
| `reports-and-ops` | 9 | report ranges, grouping, empty periods, real PDF/DOCX/CSV/MD files, context export, durable rate limiting (shared across instances, concurrent burst, login), maintenance endpoint auth |
| `templates` | 6 | templates, note categories, Word template parsing, AI Documenter |

Mocks (`tests/helpers/fake-groq.ts`, `fake-storage.ts`, `tests/e2e/mock-services.mjs`) reproduce the providers' real response shapes: Groq chat completions incl. `tool_calls`, rate-limit headers, error bodies (`invalid_api_key`, `rate_limit_exceeded`, `tool_use_failed`, …), network failures; Cloudinary signed uploads (signature verified), `resource`, `destroy` ("ok"/"not found"), authenticated downloads, injected failures.

**End-to-end (11)** — registration/login/logout/redirects; note → autosave → reload → history → export; failed save → retry; two-tab conflict; Groq key → AI writing reject/accept → usage; template + AI Documenter; **critical journey** (key → project → daily note → AI summary → original note preserved → upload Markdown → "Indexed, 1 knowledge item" → Ask AI scoped to the project with sources from the entry and the file → report preview → real PDF download → delete file → 404 → Ask AI no longer cites it, no browser errors); AI failure never loses a note (saved as failed → add key → retry); two accounts (notes, entries, search, Ask AI scope, entry page); transparent token refresh; mobile layout on nine pages.

## Running

```bash
# MongoDB reachable at mongodb://127.0.0.1:27017 (or set MONGODB_TEST_URI / E2E_MONGODB_URI)
npm test
npm run build && npm run test:e2e
```

E2E global setup drops `workvault_e2e` (refuses any other name) and builds indexes with the real `npm run db:ensure-indexes` script. First run on a machine: `npx playwright install chromium`.

## Real-provider smoke test

Not automated (it spends real quota). Run once per environment with your own credentials:

1. Configure Cloudinary; deploy or `npm run dev`.
2. Settings → AI providers: add two real Groq keys (two accounts) → both **Connected**.
3. Daily Progress: save a note → "AI structured"; save two more → AI usage tab shows the calls alternating between the keys.
4. Project → Documents: upload a real PDF → "Indexed" with knowledge items; download it (link valid 5 minutes).
5. Ask AI about the note and the PDF → answer with sources (entry + `file — Page n`).
6. Reports → download PDF and DOCX; open both.
7. Delete the PDF → it disappears from the library and the Cloudinary Media Library (`WorkVault/<userId>/…`); Ask AI no longer cites it.

**Status: not yet performed** — no real Groq or Cloudinary credentials were available.

## Regression suites added for modules, merging, reports and the admin console

- `tests/unit/regression-features.test.ts` — merge logic (duplicates, rewording, idempotence,
  Roman Urdu), model selection, report columns and cover letter, periods, path normalisation,
  admin metadata filtering, zero-filled series.
- `tests/integration/same-day-and-modules.test.ts` — merge / replace / separate, no AI call when
  nothing is new, tenant isolation of same-day lookups, module validation, project columns,
  report options and both PDF orientations, weak-model routing and the tool-capability retry
  (Groq MOCKED).
- `tests/integration/admin.test.ts` — 401/403 on every admin endpoint, real totals, no note
  content or key values in admin responses, failed-login auditing, persisted redacted logs,
  role/status safety rules, session revocation, page-view privacy, the ops assistant (Groq MOCKED).
- `tests/e2e/features.spec.ts` — modules + today preselected + same-day merge + module-aware
  portrait report download; the Ask AI panel scrolls on its own; button ripple; admin console
  navigation and access denial for regular users.

## Landing page and narration

- `tests/e2e/landing.spec.ts` covers the public page at `/`:
  - an anonymous visitor gets no console errors and no `/auth/me` call;
  - the hero demo runs without network requests;
  - the theme toggle persists across a reload, and the FAQ opens;
  - at 390px the mobile menu opens and closes with Escape, with no horizontal overflow;
  - a signed-in user's main action reads "Open your dashboard".
- `tests/unit/first-person.test.ts` covers the first-person rewrite of AI text (entries and reports).
- `tests/e2e/project-select.spec.ts`:
  - a new account's project dropdown says "No projects yet";
  - "+ Add new project…" opens the project form, and the created project is selected;
  - the surrounding progress form is not submitted.
