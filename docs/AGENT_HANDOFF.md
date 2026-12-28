# WorkVault — Agent Handoff

_Last updated 2026-12-24._ Read [PRODUCT_SCOPE.md](PRODUCT_SCOPE.md) for the vision, [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) for structure, [QA_VERIFICATION_REPORT.md](QA_VERIFICATION_REPORT.md) for what is verified.

## Ground rules

- Original user input is never replaced by AI output; AI output is validated with Zod and labelled as interpretation.
- Every tenant query goes through an `AccessScope` (`scopeFrom(auth)`); never trust client-supplied user/workspace/role/ownership.
- No process-local state for distributed behaviour; no unawaited promises; long work is leased and resumable.
- No vector databases or embeddings. Retrieval = MongoDB text indexes + exact filters + Groq tool calling.
- Routes stay thin; logic lives in service classes with injected dependencies.

## Modules

| Module | Key files | Status |
|---|---|---|
| Auth & sessions | `src/modules/auth`, `src/lib/security/*` | Done, tested |
| Daily progress | `src/modules/progress/*`, `src/components/progress/*`, `/progress` | Done, tested (Groq mocked) |
| Groq | `src/modules/groq/{groq-gateway,groq-credential,groq-usage}.service.ts`, `key-rotation.ts`, `quota-policy.ts` | Done, tested (mocked) |
| Ingestion | `src/modules/ingestion/*` | Done, tested (mocked) |
| Files + deletion | `src/modules/files/{file.service,file-deletion.service}.ts`, `src/components/library/*` | Done, tested (Cloudinary mocked) |
| Assistant | `src/modules/assistant/*`, `src/components/assistant/*` | Done, tested (model mocked) |
| Reports / context export | `src/modules/reports/*`, `src/modules/projects/project-context-export.ts` | Done, tested |
| Maintenance | `src/modules/maintenance/maintenance.service.ts`, `/api/v1/internal/maintenance`, `vercel.json` | Done, tested |
| Notes (rich text) | `src/modules/documents/*`, `src/components/notes/*`, `/notes` | Done (unchanged), tested |

## Adding things safely

- **New file format:** implement `ContentExtractor` in `src/modules/ingestion/extractors/`, register it in `extractors/index.ts`, add the extension to `FILE_TYPES` with a signature rule in `matchesSignature`, and a test with a real generated file.
- **New assistant tool:** add a Zod schema + JSON definition in `assistant-tools.ts`, implement retrieval in `RecordsSearchService` bounded by `this.base(...)`, register every returned record with `SourceRegistry`, add an isolation test.
- **New AI purpose:** call `groqGateway.generate` (never `GroqClient` directly), validate output with Zod via `parseJsonOutput`, mark invalid output with `markUsageOutcome`.

## Next steps

1. Real-provider smoke test (Groq with two accounts, Cloudinary) — [TESTING.md](TESTING.md#real-provider-smoke-test).
2. Content-Security-Policy with nonces.
3. Upgrade the dev test toolchain (Vitest 5 / Vite 8) to clear dev-only advisories.
4. Workspace invitations, password reset, email verification.
5. Optional: a Unicode font for PDF exports (Urdu script).
