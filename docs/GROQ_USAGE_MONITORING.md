# Groq Usage Monitoring

## What is recorded

Every Groq call (generation, connection test, failed attempts) creates a `GroqUsageEvent`:
`purpose`, model, `promptTokens` / `completionTokens` / `totalTokens` **exactly as Groq reported them** in `usage`, duration, HTTP status, `outcome` (`success`, `rate_limited`, `invalid_key`, `model_error`, `provider_error`, `network_error`, `invalid_output`) and Groq's error code.

Reconciliation rules:
- Failed calls count as a request with 0 tokens (Groq counts the request; no usage is returned).
- If Groq returned usage but WorkVault could not use the output (invalid JSON, truncated), the tokens are still recorded and the event is marked `invalid_output`.
- Network errors and timeouts are recorded with `errorCode` `NETWORK` / `TIMEOUT`.

Events expire after 90 days (TTL index).

## Provider-reported vs estimated

Groq's headers describe two dimensions only:

| Header | Meaning |
|---|---|
| `x-ratelimit-limit-requests` / `-remaining-requests` / `-reset-requests` | Requests **per day** (RPD) |
| `x-ratelimit-limit-tokens` / `-remaining-tokens` / `-reset-tokens` | Tokens **per minute** (TPM) |
| `retry-after` | Seconds to wait (on 429) |

These are stored per quota group as `providerSnapshot` and shown as **Groq-reported**. Reset durations like `2m59.56s` are parsed into absolute times.

Requests per minute and tokens per day are not reported by Groq. WorkVault shows them only if the user enters the limits from the Groq console (**Configured limits**). They are then computed from local usage events over rolling 60 s / 24 h windows and labelled **Estimated**. Nothing is shown for a dimension without a known limit.

## Dashboard (Settings → AI usage)

- Key counts: configured, healthy, near limit, rate-limited groups, invalid/disabled.
- Last 24 h: requests, failed, input tokens, output tokens.
- Per quota group: status (ACTIVE / NEAR_LIMIT / COOLDOWN) with reason and resume time; a meter per known dimension (used / limit, %, source, reset time); raw local counters; the time Groq headers were last observed; a configured-limits editor.
- Requests per day for 14 days.
- The 20 most recent calls.

Data comes from `GET /api/v1/groq/metrics` and is polled every 15 s **only while the usage tab is open and visible** (no background polling elsewhere). The dashboard home page shows 24 h requests and tokens.
