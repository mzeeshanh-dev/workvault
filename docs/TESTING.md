# Testing

| Command | What runs | External services |
|---|---|---|
| `npm run test:unit` | `tests/unit` — pure logic | None |
| `npm run test:integration` | `tests/integration` — real route handlers/services against **real MongoDB** | MongoDB required; Groq and Cloudinary **mocked** |
| `npm test` | Both of the above | MongoDB required |
| `npm run test:e2e` | Playwright, Chromium, against a **production build** | MongoDB required; Groq and Cloudinary **mocked** by `tests/e2e/mock-services.mjs` |

## Test levels (labels are deliberate)

- **Unit** (70 tests): encryption, key rotation, masking, JWT, password hashing, rate limiter, CSRF, regex escaping, Tiptap text/validation/Markdown, Groq header parsing, quota policy (97 % boundary, cooldown, recovery, ranking, error classification), AI output validation, Cloudinary signing and verification using the real SDK (no network).
- **Integration** (79 tests): auth (21), documents/projects/isolation (20), Groq (25, mocked HTTP API), files (13, fake storage). They use a real local MongoDB; every file gets its own `workvault_test_*` database, dropped before and after.
- **End-to-end** (9 browser tests): registration/login/logout/redirect; project → document → formatted typing → autosave → reload → reopen → manual save → history → export; failed save → retry; two-tab conflict; Groq key add (invalid rejected) → test connection → AI reject (original preserved) → edit + accept → persisted → usage dashboard; upload → list → signed download → Vault → delete; two accounts with no cross-tenant access (UI + API); transparent access-token refresh; mobile layout with no horizontal overflow on six pages + drawer navigation.

The E2E mock services are not real integrations. The Cloudinary mock verifies WorkVault's upload signature with the shared test secret and issues real response signatures; it runs over HTTPS because the Cloudinary SDK only supports HTTPS.

## Running

```bash
# MongoDB must be reachable (default mongodb://127.0.0.1:27017)
npm test
npm run build && npm run test:e2e     # E2E uses the existing .next build via `next start` on :3100
```

Options: `MONGODB_TEST_URI` (integration server, no database name), `E2E_MONGODB_URI` (must contain `workvault_e2e`; it is dropped at the start of each run).

## Real-provider smoke test

Not automated (it spends real quota). Run it once per environment with your own credentials:

1. Set real Cloudinary variables; start the app (`npm run dev`).
2. Settings → AI providers: add a real Groq key → expect **Connected**, a model list, and Groq-reported limits on the AI usage tab.
3. In a document, select a paragraph → AI assist → *Fix grammar* → check the proposal → Reject (text unchanged) → run again → Accept → reload (persisted).
4. AI usage tab: the calls appear with real token counts; requests/day matches the Groq console.
5. Project → Files: upload a PDF → download it (link opens within 5 minutes) → delete it → confirm it is gone in the Cloudinary console (Media Library, folder `WorkVault/<userId>/…`).
6. Wait 5+ minutes and confirm an old download link no longer works.

**Status:** not yet performed. No Groq or Cloudinary credentials were available during this iteration.
