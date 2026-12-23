# Groq Configuration

WorkVault has **no shared server-side Groq key**. Each user adds their own keys in **Settings → AI providers**.

## Adding a key

1. Enter a label, the Groq organization name (quota group) and the key (`gsk_…`).
2. The server checks the key format and rejects duplicates (SHA-256 fingerprint).
3. It calls `GET /models` with the key. If Groq answers 401/403 the key is rejected and **not stored**. A network failure does not block saving; the key can be tested later.
4. The key is encrypted (AES-256-GCM) and stored with a masked copy (`gsk_********************abcd`).
5. A full connection test runs immediately and its result is shown.

## Connection test (`POST /api/v1/groq/credentials/:id/test`)

Real requests, nothing simulated:
1. Decrypt the key server-side (`CONFIGURATION_MISSING` if the encryption key is unavailable).
2. `GET /models`: validates the key and refreshes the model list (no tokens spent).
3. If the preferred model is not listed → `MODEL_UNAVAILABLE` (no completion sent).
4. A 1-token chat completion to the preferred model: confirms model access and captures rate-limit headers. It is recorded as a usage event with purpose `connection_test`.

Statuses shown: Connected, Invalid API key, Model unavailable, Rate limited, Network error, Configuration missing, Provider error.

## Models

- The selectable list comes from Groq's `/models` for that key: active models only, excluding speech, TTS and guard models (`isChatModel`). "Refresh models" re-fetches it.
- A preferred model must be in the fetched list. If Groq later retires it, generation returns `GROQ_MODEL_UNAVAILABLE` (422) with a pointer to settings; it does not silently switch models.
- `GROQ_DEFAULT_MODEL` (default `llama-3.3-70b-versatile`) is only used to preselect a model when it is available to the key. The previous UI hard-coded `mixtral-8x7b-32768`, which Groq has retired.

## Other operations

Enable/disable (a disabled key is never selected), rename, change organization (moves the key to that quota group), delete (also removes an empty quota group; the key is not revoked at Groq).

## HTTP client

`modules/groq/groq-client.ts` uses `fetch` against `GROQ_API_BASE_URL` (default `https://api.groq.com/openai/v1`), with:
- an `AbortController` timeout (`GROQ_TIMEOUT_MS`, default 25 s);
- no automatic retries (routing decides; see [GROQ_QUOTA_ROUTING.md](GROQ_QUOTA_ROUTING.md));
- full access to response headers and error bodies (`error.code`).

`groq-sdk` was removed: it retries 429s internally, which would hide them from quota routing.

## Real-provider status

No real Groq key was available while this iteration was built. All Groq behaviour is verified against a mocked Groq API (integration tests and the E2E mock server). Before relying on it in production, run the smoke test in [TESTING.md](TESTING.md#real-provider-smoke-test).
