# QA Verification Report

Date: 2026-12-24. Environment: Windows 11, Node 26, MongoDB 7.0 (local, standalone), Next.js 15.5.31, React 19, Mongoose 9.13 (MongoDB driver 7.9), Zod 4.6.

## Results

| Check | Result |
|---|---|
| `npm run typecheck` | **Passed** (0 errors) |
| `npm run lint` (src, tests, scripts; zero warnings) | **Passed** |
| `npm run test:unit` | **Passed** — 89 / 89 |
| `npm run test:integration` (real MongoDB) | **Passed** — 114 / 114 |
| `npm run build` (production) | **Passed** |
| `npm run test:e2e` (production build, Chromium) | **Passed** — 11 / 11 |
| `npm audit --omit=dev` | **0 vulnerabilities** |
| `npm audit` (incl. dev tools) | 6 advisories in dev-only tooling (Vitest 2 chain: `tinypool`, `esbuild`, `@vitest/mocker`) — not deployed |
| Real Groq account | **Not run** — no credentials available (blocked) |
| Real Cloudinary account | **Not run** — no credentials available (blocked) |
| Vercel deployment | **Not run** — no Vercel project/credentials (blocked); build output and configuration verified locally |

"Passed" for Groq/Cloudinary behaviour means **against mocks** that reproduce the real APIs' shapes and failure modes; it is not proof that the real providers behave identically.

## Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| Multiple projects; rough daily note; original preserved; structured AI summary; correct dates; searchable; AI failure keeps the entry | ✅ (AI mocked) | `progress.test.ts`, E2E journey + failure test |
| Upload per project; stored in Cloudinary; metadata in MongoDB; controlled access; AI extraction with source; chatbot retrieval; duplicates prevented | ✅ (providers mocked) | `documents-ingestion.test.ts`, E2E journey |
| Deletion invalidates knowledge; Cloudinary/MongoDB consistent incl. retries | ✅ (Cloudinary mocked) | deletion tests (failure at each step), E2E |
| Multiple personal Groq keys; encrypted; round-robin; concurrency-safe; 429 cooldown; bounded fallback; invalid keys handled; no cross-user key use | ✅ (Groq mocked) | `groq.test.ts`, `groq-rotation.test.ts`, `isolation.test.ts` |
| Assistant: project dropdown + All Projects; real server-side tools; filters; sources; honest "not found"; no unauthorized data | ✅ (model mocked) | `assistant.test.ts`, E2E journey |
| Reports: correct date filtering; actual dates; DOCX, PDF, CSV | ✅ | `reports-and-ops.test.ts`, E2E PDF download |
| No TS errors, lint clean, tests pass, build succeeds, indexes documented/maintainable, Vercel configuration documented, secrets handled | ✅ | this report, `DATABASE_SCHEMA.md`, `VERCEL_DEPLOYMENT.md` |

## Defects found and fixed during verification

| Severity | Defect | Fix |
|---|---|---|
| High | Two concurrent edits of one progress entry raced on the version snapshot's unique index → **500** | Duplicate snapshot is now reported as **409 `REVISION_CONFLICT`** (test: exactly one of two concurrent edits wins) |
| High | Ask AI page crashed in current Chromium: `scrollIntoView()` now returns a Promise, which an expression-bodied `useEffect` handed to React as its cleanup | Effects use block bodies; E2E asserts no page errors |
| Medium | Timeline search returned 500 when the text index was missing | Regex fallback (as the assistant already had); index setup verified in E2E |
| Medium | Very short but valid text files were classified "no readable text" | The stray-character heuristic now applies to PDFs only |
| Medium | E2E index setup silently did nothing under Playwright's loader | Global setup runs the real `db:ensure-indexes` script and asserts the text index exists |
| Low | Deprecated Mongoose `new: true` option | `returnDocument: "after"` everywhere |

## Known issues and limitations

| Severity | Issue |
|---|---|
| Medium | Groq and Cloudinary have not been exercised with real accounts; run the smoke test in [TESTING.md](TESTING.md#real-provider-smoke-test) before relying on them. |
| Medium | No Content-Security-Policy header yet (Next.js inline scripts need a nonce setup). Other security headers are set. |
| Medium | On the Vercel Hobby plan the maintenance cron runs daily, so automatic retries can take up to 24 h (users can retry immediately from the UI). |
| Low | The 97% quota rule uses free-tier default limits for dimensions Groq does not report; paid-tier users should enter their limits, or keys may pause early. 429s are always authoritative. |
| Low | PDF exports cannot draw non-Latin-1 scripts (e.g. Urdu) with the built-in font; those characters show as "?" in the PDF only (DOCX/CSV/Markdown are full Unicode). |
| Low | No OCR: scanned PDFs are stored and reported as not searchable. Legacy `.doc/.xls` are not accepted. |
| Low | Very large documents are partially indexed (≤ 400 000 characters of text, knowledge from the first ≤ 56 000 characters); the file is flagged "Partly indexed". |
| Low | Dev-only advisories in the Vitest 2 toolchain; upgrading requires Vitest 5 + Vite 8 + `@types/node` 26. |
| Low | Workspace invitations UI, email verification and password reset are not implemented. |
