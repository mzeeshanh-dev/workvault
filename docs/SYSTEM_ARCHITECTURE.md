# System Architecture

## Shape

A single Next.js 14 (App Router) application — a modular monolith — deployed on Vercel. There is no separate backend service.

```
Browser ──► Next.js pages (client components, TanStack Query)
   │
   ├──► /api/v1/* route handlers (Node.js runtime, thin)
   │        │  lib/http/route.ts: CSRF check → auth → role check → handler → no-store
   │        ▼
   │     modules/*/…service.ts  (business logic)
   │        │
   │        ├──► infrastructure/database (Mongoose → MongoDB / Atlas)
   │        ├──► modules/groq/groq-client.ts (fetch → Groq API, user-supplied keys)
   │        └──► infrastructure/storage/cloudinary.ts (signing, admin API)
   │
   └──► Cloudinary (direct signed upload / expiring signed download — bytes never pass through Next.js)
```

## Directory layout

| Path | Contents |
|---|---|
| `app/(auth)` | Login, register pages |
| `app/(dashboard)` | Authenticated pages: dashboard, projects, documents, editor, vault, settings, admin |
| `app/api/v1` | Route handlers (one folder per resource) |
| `modules/<domain>` | Services + zod schemas: `auth`, `workspaces`, `projects`, `documents`, `files`, `groq`, `ai-writing`, `dashboard`, `admin` |
| `infrastructure/database` | Mongo connection cache and Mongoose models |
| `infrastructure/storage` | Cloudinary adapter behind a `StorageProvider` interface |
| `lib/` | Cross-cutting: `config/env` (validated config), `security/*`, `crypto/encryption`, `errors`, `validation`, `http/route`, `api/*` (browser client), `documents/tiptap` (shared JSON helpers), `ai/writing-actions` |
| `components/` | UI kit (`components/ui`), feature components (documents, files, settings, projects, layout) |
| `hooks/` | `use-document-autosave`, `use-debounced-value` |
| `scripts/` | Operational CLIs (indexes, admin bootstrap, key rotation, storage cleanup) |
| `tests/` | `unit/`, `integration/` (real MongoDB), `e2e/` (Playwright) |

## Request pipeline (`lib/http/route.ts`)

Every handler is wrapped by `publicRoute` or `authedRoute`:

1. **CSRF**: `validateOrigin` rejects cross-site mutations (`Sec-Fetch-Site`, `Origin`, `Referer`).
2. **Authentication**: `authenticateRequest` verifies the JWT, then re-reads session, user status and workspace membership from MongoDB. Middleware is not used for authorization.
3. **Authorization**: `access: "read" | "write" | "admin" | "superadmin"`.
4. **Errors**: `AppError` subclasses map to status codes; unknown errors become a generic 500 (message only in development). `Retry-After` is set for 429.
5. **Caching**: every response gets `Cache-Control: no-store`; every route is `dynamic = "force-dynamic"`.

Services receive explicit IDs (`workspaceId`, `userId`) and scope **every** query by workspace (or by user for Groq credentials). Cross-tenant IDs return 404, indistinguishable from missing records.

## Dependency injection

Kept pragmatic: services are classes with module-level default instances. Providers that talk to the outside world are injected through constructors so tests can substitute them:

- `new GroqService(new GroqClient({ fetchImpl }))`
- `new FileService(storageProvider)`
- `new AiWritingService(groqService)`

## Server/client boundary

All modules touching secrets, the database or providers start with `import "server-only"`, so importing them from a client component fails the build. The production build was scanned: no secret names or values, Mongoose, Argon2 or crypto code appear in `.next/static`.

## Key design decisions

| Decision | Reason |
|---|---|
| `fetch` client instead of `groq-sdk` | Need every rate-limit header, our own timeout, and no hidden 429 retries (they would defeat quota routing). |
| Optimistic concurrency (`expectedRevision`) instead of locks | Stateless serverless functions; conflicts are rare and explicit. |
| Checkpoint versioning instead of a version per save | Prevents a snapshot on every autosave. |
| Direct-to-Cloudinary signed uploads | Vercel request body limits; no file bytes in functions. |
| HttpOnly cookies + single-flight refresh in the browser | No tokens in JavaScript or localStorage. |
| In-memory rate limiter kept | Best-effort per instance; account lockout in MongoDB is the durable control. A shared store (e.g. Upstash Redis) would be needed for global limits. |
