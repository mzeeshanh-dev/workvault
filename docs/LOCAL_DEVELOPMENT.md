# Local Development

## Requirements

- Node.js ≥ 20.11.
- MongoDB 6+ reachable locally. Any of:
  - a local `mongod` (used during development: MongoDB 7.0 on `127.0.0.1:27017`);
  - Docker: `docker compose -f docker-compose.dev.yml up -d` (development only);
  - a free MongoDB Atlas cluster (set `MONGODB_URI`).

## Setup

```bash
npm install
cp .env.example .env.local        # dev works with defaults; set real values for Groq/Cloudinary testing
npm run db:migrate                 # only when upgrading an existing database
npm run db:ensure-indexes          # optional in dev (autoIndex is on outside production)
npm run dev                        # http://localhost:3000
```

In development, missing secrets fall back to fixed local values, so the app runs with no `.env.local`. Production refuses those fallbacks.

- Groq: no server key is needed; each user adds a key under Settings → AI providers.
- Cloudinary: without credentials the app works, but uploads are disabled with an explanatory banner.

## Useful scripts

| Script | Purpose |
|---|---|
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint over `src`, `tests`, `scripts` (`next/core-web-vitals` + `no-explicit-any`), zero warnings allowed |
| `npm test`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e` | See [TESTING.md](TESTING.md) |
| `npm run admin:create` | `ADMIN_EMAIL=… ADMIN_NAME=… ADMIN_PASSWORD=… npm run admin:create` — create or promote a Super Admin |
| `npm run db:ensure-indexes` | Sync indexes with the schemas |
| `npm run keys:rotate` | Re-encrypt Groq keys after changing `APP_ENCRYPTION_KEY` |
| `npm run db:migrate` | One-time, idempotent data migration to the current schema |
| `npm run maintenance` | One maintenance pass: unfinished deletions, ingestion and AI enrichment retries |

Scripts load `.env*` like Next.js and run with `--conditions=react-server` so the `server-only` guard allows them.
