# Local Development

## Requirements

- Node.js ≥ 20.11 (developed on 24.11).
- MongoDB 6+ reachable locally. Any of:
  - a local `mongod` (used during development: MongoDB 7.0 on `127.0.0.1:27017`);
  - Docker: `docker compose -f docker-compose.dev.yml up -d` (development only; this file was not exercised during this iteration because Docker was not installed);
  - a free MongoDB Atlas cluster (set `MONGODB_URI`).

## Setup

```bash
npm install
cp .env.example .env.local        # dev works with defaults; set real values for Groq/Cloudinary testing
npm run db:ensure-indexes          # optional in dev (autoIndex is on outside production)
npm run dev                        # http://localhost:3000
```

In development, missing secrets fall back to fixed local values, so the app runs with no `.env.local`. Production refuses those fallbacks.

- Groq: no server key is needed; each user adds a key under Settings → AI providers.
- Cloudinary: without credentials the app works, but uploads are disabled with an explanatory banner.

## Useful scripts

| Script | Purpose |
|---|---|
| `npm run typecheck` / `npm run lint` | `tsc --noEmit` / ESLint (`next/core-web-vitals` + `no-explicit-any`) with zero warnings allowed |
| `npm test`, `npm run test:unit`, `npm run test:integration`, `npm run test:e2e` | See [TESTING.md](TESTING.md) |
| `npm run admin:create` | `ADMIN_EMAIL=… ADMIN_NAME=… ADMIN_PASSWORD=… npm run admin:create` — create or promote a Super Admin |
| `npm run db:ensure-indexes` | Sync indexes with the schemas |
| `npm run keys:rotate` | Re-encrypt Groq keys after changing `APP_ENCRYPTION_KEY` |
| `npm run storage:cleanup` | Retry failed Cloudinary deletions; expire abandoned uploads |

Scripts load `.env*` like Next.js and run with `--conditions=react-server` so the `server-only` guard allows them.
