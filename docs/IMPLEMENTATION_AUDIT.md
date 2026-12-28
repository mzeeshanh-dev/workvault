# Implementation Audit (2026-12 iteration)

Starting point: commit `0e402ca` (Next.js 14 app with auth, workspaces, projects, Tiptap notes, column-based progress tables, a two-step "planner + answer" assistant, Groq multi-key storage with quota routing, Cloudinary uploads).

## Findings in the existing code

| Area | Finding | Resolution |
|---|---|---|
| Product fit | Progress was a configurable table (columns, dropdowns) — a form, not a daily memory; no original-input/AI separation beyond one column | Replaced by daily entries: original input + validated insights + history; reports generated from entries; old rows migrated (`npm run db:migrate`) |
| Groq routing | Selection was "most headroom, then least recently selected" per quota group — not round-robin, not atomic across instances | Atomic MongoDB counter + ring order (`key-rotation.ts`); key-level cooldowns |
| Groq errors | 403 treated as an invalid key (permanent); 5xx retried once on the same key; no key cooldown | 403 distinguished (model permission vs access); exponential transient cooldowns; failover to next key; bounded to 4 calls |
| Groq service | One 890-line class mixing CRUD, routing, recording and reporting | Split: credential service, gateway, usage service, rotator, view mapper |
| Assistant | No tool calling: a planner call produced keywords, then all sources were stuffed into one prompt | Real Groq tool calling with five Zod-validated server tools, scoped retrieval, citation registry, bounded loop, fallback |
| Uploads | Files were stored but never read: no extraction, no knowledge, assistant could not use them | Ingestion pipeline (signature checks, ZIP-bomb protection, located extraction, provenance-checked knowledge) |
| Deletion | `isDeleted` + `storageCleanupPending` flags; nothing derived to clean; cleanup only by a manual script | Explicit state machine with recorded failures, user retry, cron retries |
| MIME trust | Upload type decided by the browser-reported MIME type | Extension decides the claim; bytes verified on the server |
| Rate limiting | In-memory map per instance (ineffective on Vercel) | MongoDB fixed-window buckets with TTL |
| Background work | None; no way to resume failed work | Leases + `/api/v1/internal/maintenance` (Vercel Cron, `CRON_SECRET`) |
| Time zones | Progress dates were strings without a zone; user zone not editable | Entries store work date + IANA zone + UTC instant; profile endpoint; DST-aware range bounds |
| Dependencies | Critical/high advisories in `next` 14, `mongodb` driver (via `mongoose` 8), `mammoth`, `zod` 3, PostCSS | Next 15.5.31 + React 19, Mongoose 9 (driver 7.9), mammoth 1.13, Zod 4, PostCSS override → 0 production advisories |
| Structure | Code at the repository root; one 366-line files panel; assistant page with inline renderer and sources | `src/` layout; features split into components and hooks (`progress/`, `library/`, `assistant/`, `reports/`, `dashboard/`, `projects/`) |
| Naming | "Documents" meant rich-text notes while uploads were "Vault" | UI: **Notes** (rich text) and **Documents** (uploads); API naming documented |

## Kept (verified, not rewritten)

Authentication and session security, CSRF, workspaces/RBAC, project CRUD, Tiptap notes with autosave/versions/templates/AI writing, encryption and key rotation, Cloudinary signing, the 97% quota evaluation (now an eligibility filter for rotation).

## Removed as dead or superseded

`ProgressReport` model, progress-report routes/pages/components, the column summarizer (`/ai/progress-summary`), the monolithic `groq.service.ts`, the Vault page and `files-panel`, `storage-cleanup` script (replaced by `maintenance`), in-memory rate limiter, `rankGroups` policy.
