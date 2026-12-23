# WorkVault — Agent Handoff

_Last updated 2026-11-02._ Read [IMPLEMENTATION_AUDIT.md](IMPLEMENTATION_AUDIT.md) for the before/after record and [QA_VERIFICATION_REPORT.md](QA_VERIFICATION_REPORT.md) for evidence.

## Architecture

Next.js 14 App Router modular monolith on Vercel. Route handlers are thin (`lib/http/route.ts` does CSRF → auth → role → handler → `no-store`); business logic is in `modules/*/…service.ts`; Mongoose models are in `infrastructure/database/models`; Cloudinary is behind `infrastructure/storage/cloudinary.ts`; Groq is called through `modules/groq/groq-client.ts` (fetch). The browser uses TanStack Query with keys in `lib/api/query-keys.ts` and `lib/api/client.ts` (single-flight token refresh). See [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

> RAG, chatbot, embeddings, vector/semantic search are **postponed**. Do not add them.

## Modules and status

| Module | Key files | Status |
|---|---|---|
| Auth & sessions | `modules/auth/auth.service.ts`, `lib/security/*`, `app/api/v1/auth/*` | Done, integration + E2E tested |
| Workspaces/RBAC | `modules/workspaces`, `lib/security/auth-context.ts` | Done; no invitation UI |
| Projects | `modules/projects/project.service.ts`, `app/(dashboard)/projects/*` | Done |
| Documents/editor | `modules/documents/*`, `components/documents/*`, `hooks/use-document-autosave.ts`, `app/(dashboard)/documents/[id]/page.tsx` | Done |
| Versions/export | `document.service.ts` (`maybeCheckpoint`, `restoreVersion`), `document-export.ts` | Done |
| Groq | `modules/groq/{groq-client,rate-limit-headers,quota-policy,groq.service}.ts`, `components/settings/groq-*` | Done; **mock-verified only** |
| AI writing | `lib/ai/writing-actions.ts`, `modules/ai-writing/ai-writing.service.ts`, `components/documents/ai-assist.tsx` | Done; **mock-verified only** |
| Files | `modules/files/file.service.ts`, `components/files/files-panel.tsx`, `app/(dashboard)/vault` | Done; **mock-verified only** |
| Dashboard | `modules/dashboard/dashboard.service.ts` | Done |
| Admin | `modules/admin/admin.service.ts`, `app/(dashboard)/admin` | Suspend/reactivate |

Removed this iteration: work logs + decisions (no UI, out of scope; recoverable from commit `fd137ed`), `FileExtraction`, `Job`, `Export` models, `groq-sdk`, `workflow`, and unused dependencies. See the audit for reasons.

## Database models

User, Session, Workspace, WorkspaceMember, Project, ProjectDocument, DocumentVersion, Folder, File, GroqCredential, QuotaGroup, GroqUsageEvent, AuditLog — [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md).

## API

[API_REFERENCE.md](API_REFERENCE.md). Conventions: zod validation (`parseWith`), `toObjectId` for IDs (400 on malformed), 404 for cross-tenant IDs, `expectedRevision` for document writes.

## Configuration

[ENVIRONMENT_VARIABLES.md](ENVIRONMENT_VARIABLES.md). Dev runs with no env file; production rejects missing or placeholder secrets.

## Testing

`npm test` (unit + integration, needs MongoDB), `npm run test:e2e` (needs a fresh `npm run build`). Mocks: `tests/helpers/fake-groq.ts`, the in-file fake storage in `tests/integration/files.test.ts`, and `tests/e2e/mock-services.mjs`. [TESTING.md](TESTING.md).

## Known issues and risks

1. **Dependency advisories** (`npm audit`: 1 critical in `next` 14.x, high in `zod` 3.x and `postcss`). Upgrading to Next 15/16, Tiptap 3 and zod 4 is the top follow-up. No middleware is used, which removes one class of Next.js auth-bypass issues, but upgrade anyway.
2. **Groq and Cloudinary never exercised with real credentials.** Run the smoke test before relying on them.
3. Rate limiting is in-memory per instance (lockout is durable). Add a shared store for global limits.
4. A stolen refresh token used within the 15 s grace window gets the same pair as the victim (documented trade-off).
5. Quota grouping relies on the user entering the correct organization name (Groq does not expose org IDs).
6. The `keepalive` save on navigation is best-effort and limited to 64 KB bodies; the leave-page warning is the primary guard.
7. No workspace invitation flow, password reset or email verification.

## Security assumptions

HTTPS in production (Secure cookies); `NEXT_PUBLIC_APP_URL` set correctly; secrets differ per environment; MongoDB user scoped to one database; Super Admin is a platform role with no content access ([AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md)).

## Deployment

[VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md): set env vars per environment → deploy → `npm run db:ensure-indexes` against Atlas → optional `npm run admin:create` → smoke test.

## Suggested next steps

1. Real-provider smoke test (Groq + Cloudinary) on a preview deployment.
2. Framework upgrade (Next 15+, Tiptap 3, zod 4) to clear the audit findings; rerun all three test levels.
3. Workspace invitations + member role management.
4. Shared rate-limit store; a Vercel Cron route for `storage:cleanup`.
