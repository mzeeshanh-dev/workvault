# Super Admin console

`/admin` is visible only to accounts with `systemRole: SUPER_ADMIN`. Every `/api/v1/admin/*`
endpoint re-checks the role server-side (`authedRoute(..., { access: "superadmin" })`); regular
users get 403 and signed-out visitors 401.

## Two separate areas

| | Normal user (`USER`) | Super Admin (`SUPER_ADMIN`) |
|---|---|---|
| Lands on | `/dashboard` | `/admin` |
| Sidebar | Workspace app: Dashboard, Daily Progress, Ask AI, Projects, Documents, Reports, Notes, Templates, Settings | Console only: Overview, Users, Activity, Traffic, AI usage, Logs, Ops assistant, Settings |
| Can open | Everything except `/admin` (redirected to `/dashboard`) | `/admin` and `/settings` (workspace pages redirect to `/admin`) |
| Data | Their own workspace only | Platform metadata only; other users' projects/entries/notes/files return 404 |

The UI routing is a convenience (`src/lib/auth/areas.ts`). Security is enforced by the API:
every admin endpoint requires `SUPER_ADMIN`, every workspace endpoint is scoped to the caller's
own workspace membership, and the role is **re-read from MongoDB on every request**, so a
promotion or demotion applies immediately, even to an existing session. Sign-up never accepts a
role from the request. `tests/integration/role-separation.test.ts` covers all of this.

Use a **dedicated** account for administration (e.g. `admin@your-domain.com`) and keep your
personal account a normal `USER`. `npm run admin:create` promotes an *existing* account if
`ADMIN_EMAIL` matches one, so point it only at the admin address.

## Seeding the first Super Admin

```bash
# .env (gitignored) — never commit real values
ADMIN_EMAIL=admin@your-domain.com
ADMIN_NAME=Super Admin
ADMIN_PASSWORD=<12+ characters>

npm run db:seed   # ensure indexes → migrate → create/promote the admin
```

`npm run admin:create` alone creates the account (with a personal workspace) or promotes an
existing one. Further admins can be promoted from **Users → user → Make Super Admin**.

## Sections

| Tab | What it shows | Source |
|---|---|---|
| Overview | Users, active users (7/30 d), sign-ups, entries, projects, notes, storage, Groq keys, AI calls/tokens/failures, page views, visits, errors (24 h); daily line charts; newest accounts | MongoDB aggregates |
| Users | Search / filter by status and role; projects, entries, last sign-in. Click a row for details | `users`, `projects`, `progressentries` |
| User detail | Workspaces and roles, counts, Groq key health (no key values), 30-day AI usage, active sessions, recent activity, entries per day. Actions: suspend / reactivate, make / remove Super Admin, sign out everywhere | |
| Activity | Live audit trail (30 s refresh): sign-ups, sign-ins, **failed sign-ins and lockouts**, record changes, merges, admin actions | `auditlogs` |
| Traffic | Views and visits per day, top pages, referrers, devices, browsers, countries (on Vercel) | `pageviews` (first-party) |
| AI usage | Calls / failures / tokens per day, by purpose, outcome and model, heaviest users, latency | `groqusageevents` |
| Logs | Persisted server warnings and errors (secrets redacted), searchable, expandable | `systemlogs` |
| Assistant | Ops chatbot answering from read-only analytics tools with the admin's own Groq keys | Groq tool calling |

## Privacy rules

- Admins see **metadata and counts only**: never progress text, note content, file content or
  API key values. Audit metadata is filtered to numbers, booleans and short names
  (`summariseMetadata`). Tests assert that a user's note text and key never appear in admin
  responses.
- Page views store the path with record IDs replaced by `:id`, no query string, no IP address,
  and a random per-tab visit id. Kept 180 days (TTL index). The signed-in user id comes only
  from the verified access token, never from the request body.
- System logs are kept 30 days (TTL index).

## Safety rules for actions

- Nobody can change their own status or role.
- The last Super Admin cannot be demoted; Super Admins cannot be suspended (demote first).
- Suspension and demotion revoke all of the target's sessions immediately.
- Every action is written to the audit log.

## Vercel Web Analytics

`@vercel/analytics` is installed and `<Analytics />` is rendered in `src/app/layout.tsx` when the build runs on Vercel (`VERCEL` is set; elsewhere its script would 404). It
starts collecting once the app is deployed on Vercel and Web Analytics is enabled for the
project (Vercel dashboard → Analytics). The first-party Traffic tab works everywhere.
