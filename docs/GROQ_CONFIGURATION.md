# Groq Configuration, Credential Security and Usage Monitoring

Every user adds **their own** Groq API keys (Settings → AI providers). There is no shared server key. Keys are personal: they are never used for another user's requests and never visible to anyone, including Super Admins. A user can add several keys from different Groq accounts; WorkVault rotates through them automatically ([GROQ_QUOTA_ROUTING.md](GROQ_QUOTA_ROUTING.md)).

## Adding a key

`POST /api/v1/groq/credentials { apiKey, label?, organizationName?, preferredModel? }`

1. Format check (`gsk_…`), duplicate check by SHA-256 fingerprint (unique per user).
2. `GET /models` with the key — a definite 401 rejects the key **without storing it**; a network error still lets it be saved and tested later.
3. Stored encrypted; a real connection test runs (models + 1-token completion on the preferred model, which also records rate-limit headers).

Keys from the **same Groq organization share quota**: give them the same organization name so they form one quota group and cool down together. Without a name, each key gets its own group (one key per account is the common case).

## Managing keys

Rename, enable/disable, change model, re-test, refresh models, delete (`/groq/credentials/:id`, `/test`, `/models`). A successful re-test clears an `INVALID` (401) or cooldown state. Deleting removes the ciphertext from WorkVault; it does not revoke the key at Groq.

## Encryption (`src/lib/crypto/encryption.ts`, server-only)

- AES-256-GCM, a new random 12-byte IV per encryption, 16-byte auth tag verified before decryption returns anything.
- Stored as `{ ciphertext, iv, tag, version }`; `version` is the key ID. `APP_ENCRYPTION_KEY` (64 hex chars) is required in production.
- Rotation: set `APP_ENCRYPTION_PREVIOUS_KEYS=v1:<old>`, new `APP_ENCRYPTION_KEY` + `APP_ENCRYPTION_KEY_ID=v2`, run `npm run keys:rotate`, then remove the previous keys.

## Exposure controls

| Where | Control |
|---|---|
| MongoDB | `encryptedKey`, `keyFingerprint` are `select: false`, read only by the gateway, connection test, model refresh and rotation script |
| API | Only `maskedKey` + metadata (`toCredentialViews`); tests assert raw key, ciphertext and fingerprint never appear |
| Browser | Key sent once over HTTPS, never returned; password-type input, cleared after save |
| Prompts | Keys never enter prompts; assistant tests assert no `gsk_` string reaches the model or answer |
| Logs / usage events | Logger redacts secret-like fields; usage events store no prompt content and no key |
| Ownership | Every query filters by `userId`; other users get 404 |

## Models

`GROQ_DEFAULT_MODEL` (default `llama-3.3-70b-versatile`) is preselected when available. The assistant needs a model with **tool use** support (e.g. `llama-3.3-70b-versatile`); if Groq rejects tool calls, the assistant falls back to a fixed retrieval + single answer.

## Usage monitoring

One `GroqUsageEvent` per HTTP call: credential, quota group, model, purpose (`progress:enrich`, `documents:knowledge`, `assistant:tools`, `assistant:answer`, `writing:*`, `connection_test`), prompt/completion/total tokens as reported by Groq, latency, status code, outcome (`success`, `rate_limited`, `invalid_key`, `forbidden`, `model_error`, `provider_error`, `network_error`, `invalid_output`), error code, and **attempt** (0 = first key, 1+ = failover). Kept 90 days (TTL).

`GET /groq/metrics` (Settings → AI usage): per-key state and quota dimensions, capacity left today, 14-day history in the user's time zone, the 20 most recent calls.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_DEFAULT_MODEL` | `llama-3.3-70b-versatile` | Preselected model |
| `GROQ_TIMEOUT_MS` | `25000` | Per-call timeout |
| `GROQ_API_BASE_URL` | `https://api.groq.com/openai/v1` | Only for tests (points at a mock) |
