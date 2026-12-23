<div align="center">

# WorkVault

**A private, AI-assisted home for engineering work documentation.**

Write structured project docs, keep files safe, track progress, and bring your own AI keys.

![Next.js](https://img.shields.io/badge/Next.js-14-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-green)
![License](https://img.shields.io/badge/License-MIT-yellow)

</div>

---

## Table of contents

- [Why WorkVault](#why-workvault)
- [Who it is for](#who-it-is-for)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Documentation](#documentation)
- [Milestones](#milestones)
- [Roadmap](#roadmap)
- [Security](#security)
- [Contributing](#contributing)
- [License](#license)

## Why WorkVault

Engineering work usually lives in too many places: notes in one app, status updates in chat, files in a shared drive, and progress reports rebuilt from memory every week. Context gets lost, and writing it all up is tedious.

WorkVault puts it in one place:

- **Document once, reuse everywhere.** Structured project docs with a rich editor, autosave and full version history.
- **Reporting without the grind.** Log daily progress and turn it into weekly or monthly reports, with an AI summary if you want one.
- **AI on your terms.** There is no shared server key and no data sent to a vector database. You add your own Groq API keys (stored encrypted), and the AI only works on the text you choose or on your own records.
- **Private by default.** Files sit in private storage, workspaces are role-based, and even the platform admin cannot read your content.

## Who it is for

- Engineers and small teams who need clean, searchable project documentation.
- Anyone who writes regular progress or status reports.
- People who want AI writing help without handing over a shared API key or a whole knowledge base.

## Features

| Area | What you get |
|---|---|
| **Auth & sessions** | Register/login, short-lived JWT access tokens, rotating hashed refresh tokens, CSRF origin checks, durable lockout |
| **Workspaces & RBAC** | Owner / Admin / Member / Viewer roles; a personal workspace on sign-up; workspace switching |
| **Projects & documents** | Tiptap rich-text editor (tables, task lists, links, alignment), search, filters, archive |
| **Autosave & versions** | Optimistic concurrency, automatic checkpoints, restore any version |
| **Export** | DOCX and Markdown (server-side), PDF via browser print |
| **Templates** | Built-in, custom, or uploaded (.docx / .md / .txt); document categories |
| **Progress reports** | Daily / weekly / monthly entries, configurable columns, AI summary, PDF/Word export |
| **Groq integration** | Per-user encrypted multi-key storage (AES-256-GCM), usage monitoring, quota-group routing at 97% |
| **AI writing assistant** | Rewrite selected text; AI Documenter turns rough notes into structured sections |
| **Records assistant** | "Ask AI" over your own docs and progress, scoped to one project or all, with citations |
| **File vault** | Private Cloudinary storage with folders |
| **Dashboard & admin** | Real-data dashboard; Super Admin can suspend/reactivate accounts only |

> WorkVault is deliberately **not** a RAG or chatbot product. The records assistant uses MongoDB text indexes and date filters, not embeddings or vector search.

## Tech stack

Next.js 14 (App Router, modular monolith) · React 18 · TypeScript · Tailwind CSS · TanStack Query · Tiptap · MongoDB + Mongoose · Zod · jose (JWT) · Argon2 · Cloudinary · Groq (via `fetch`) · Vitest · Playwright

## Getting started

**Requirements:** Node.js >= 20.11 and MongoDB (local, Docker via `docker-compose.dev.yml`, or Atlas).

```bash
git clone <your-repo-url>
cd WorkVault
npm install
cp .env.example .env.local   # then fill in your values
npm run dev                  # http://localhost:3000
```

Development runs without an env file. Production rejects missing or placeholder secrets. See [docs/ENVIRONMENT_VARIABLES.md](docs/ENVIRONMENT_VARIABLES.md).

After signing in, add your Groq key under **Settings → AI providers** to enable the AI features.

### Scripts

| Command | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Run the app |
| `npm run lint` / `typecheck` | Static checks |
| `npm test` | Unit + integration tests (needs MongoDB) |
| `npm run test:e2e` | Playwright tests (needs a fresh build) |
| `npm run admin:create` | Create a Super Admin |
| `npm run db:ensure-indexes` | Ensure DB indexes (run after deploying to Atlas) |
| `npm run keys:rotate` | Rotate the encryption key |
| `npm run storage:cleanup` | Remove orphaned storage files |

## Project structure

```
app/             Routes: (auth), (dashboard), api/v1
components/      UI components (editor, layout, settings, files)
modules/         Business logic per domain (*.service.ts)
infrastructure/  Mongoose models and storage (Cloudinary)
lib/             HTTP wrapper, security, API client, AI helpers
hooks/           React hooks (e.g. autosave)
scripts/         Admin and maintenance scripts
tests/           unit, integration, e2e
docs/            Detailed documentation
```

Route handlers stay thin: `lib/http/route.ts` runs CSRF → auth → role → handler → `no-store`.

## Documentation

Everything detailed lives in [docs/](docs/), including `PRODUCT_SCOPE`, `SYSTEM_ARCHITECTURE`, `AUTHENTICATION_SECURITY`, `DATABASE_SCHEMA`, `API_REFERENCE`, `GROQ_CONFIGURATION`, `GROQ_QUOTA_ROUTING`, `AI_WRITING_ASSISTANT`, `RECORDS_ASSISTANT`, `CLOUDINARY_STORAGE`, `TESTING`, `VERCEL_DEPLOYMENT` and `AGENT_HANDOFF`.

## Milestones

| # | Milestone | Status |
|---|---|---|
| 1 | Project foundation and security infrastructure | ✅ Done |
| 2 | Projects, documents, Tiptap editor, persistence | ✅ Done |
| 3 | Autosave, concurrency, versions/restore, export | ✅ Done |
| 4 | Groq credentials, usage monitoring, quota routing | ✅ Done (mock-verified) |
| 5 | AI writing assistant | ✅ Done (mock-verified) |
| 6 | Private Cloudinary file storage | ✅ Done (mock-verified) |
| 7 | Dashboard and Super Admin | ✅ Done |
| 8 | Templates, progress reports, AI Documenter, records assistant | ✅ Done (mock-verified) |
| 9 | Real-credential smoke tests and production hardening | 🔜 Next |

"Mock-verified" means tested against mocked Groq/Cloudinary; see [docs/QA_VERIFICATION_REPORT.md](docs/QA_VERIFICATION_REPORT.md).

## Roadmap

**Next up**
- Upgrade dependencies with open advisories (Next 15/16, Tiptap 3, zod 4).
- Verify Groq and Cloudinary with real credentials.
- Shared rate-limit store (Redis/Upstash) instead of per-instance memory.

**Product**
- Workspace invitations and role-management UI.
- Email verification and password reset.
- Real-time collaborative editing (currently revision checks).

**Quality**
- Tighter refresh-token grace-window handling.
- Better quota grouping (Groq does not expose org IDs).
- Larger payload support for save-on-navigate (limited to 64 KB today).
- Wider E2E coverage and a CI pipeline.

**Postponed on purpose:** vector databases, embeddings, Qdrant/Ollama, hybrid retrieval.

## Security

- Use HTTPS in production, set `NEXT_PUBLIC_APP_URL` correctly, and use different secrets per environment.
- Scope the MongoDB user to a single database.
- API keys are encrypted at rest; the Super Admin role has no content access.

Details: [docs/AUTHENTICATION_SECURITY.md](docs/AUTHENTICATION_SECURITY.md). To report a vulnerability, please contact the maintainer privately rather than opening a public issue.

## Contributing

1. Fork the repo and create a branch.
2. Run `npm run lint`, `npm run typecheck` and `npm test` before opening a pull request.
3. Keep route handlers thin and put business logic in `modules/*`.

## License

Released under the [MIT License](LICENSE).
