# Groq Key Rotation, Fallback and Quota Routing

Code: `src/modules/groq/key-rotation.ts` (ordering + atomic counter), `groq-gateway.service.ts` (calls and failover), `quota-policy.ts` (pure rules), `groq-usage.service.ts` (recording, 97% evaluation).

## Round-robin

Each user has a `GroqRotationCursor`. Every generation request does one atomic `findOneAndUpdate({ userId }, { $inc: { counter: 1 } })` and gets its **turn** number. With the user's keys in stable creation order, turn *N* starts at key `(N − 1) mod n` and walks around the ring:

```
Request 1 → Key 1    Request 4 → Key 4
Request 2 → Key 2    Request 5 → Key 1
Request 3 → Key 3    Request 6 → Key 2
```

Because the counter lives in MongoDB, concurrent requests on different serverless instances each get a distinct turn (tested: 12 concurrent requests from two gateway instances over 4 keys → exactly 3 per key). Rotations of different users are independent.

Ineligible keys are **skipped, not waited on**: the request takes the next eligible key in ring order, so one cooling key never pins traffic to a single neighbour. A key is eligible when it is enabled, valid, not in key cooldown, and its quota group is `ACTIVE`.

## Failover per error

| Groq response | Effect on the key | Request |
|---|---|---|
| 200 | `consecutiveFailures` reset, cooldown cleared, `lastUsedAt` | returned |
| 429 | Key cooldown until `Retry-After` (else the nearest reset header, else 60 s); its **quota group** goes to `COOLDOWN` too (shared org quota) | next key |
| 401 / `invalid_api_key` | `isValid = false`, status `INVALID_API_KEY` — skipped until a successful re-test | next key |
| 403 with model-permission code | status `MODEL_UNAVAILABLE` (another key may have a different model) | next key |
| other 403 | 15-minute cooldown, status `FORBIDDEN`; key stays valid | next key |
| 404 / model codes | status `MODEL_UNAVAILABLE` | next key |
| 5xx, 498, network, timeout | `consecutiveFailures++`, cooldown 15 s · 2^(n−1), max 5 min | next key; with a single key, one same-key retry after 400 ms |
| other 4xx (bad request, `tool_use_failed`) | none | returned immediately (another key would fail the same way) |

At most **4 calls** (`MAX_KEY_ATTEMPTS`) are made per request, so failures never loop or multiply cost. When no key is eligible, the request fails with **429 `GROQ_ALL_KEYS_UNAVAILABLE`** and `Retry-After` = time until the earliest cooldown ends, without calling Groq.

## The 97% rule (quota groups)

Groq exposes per-organization limits only through response headers (`x-ratelimit-*`: requests-per-day and tokens-per-minute) and 429s; it exposes no organization ID or quota API. WorkVault therefore:

- records every call and computes, per quota group, the last 60 s and the current day (midnight in the user's time zone);
- compares them with the effective limits: user-configured values (Settings → AI usage, copied from the Groq console) or model defaults (`lib/ai/groq-model-limits.ts`, the free-tier numbers);
- adds the fresh header values as provider-reported dimensions;
- pauses the group (`NEAR_LIMIT`) once any known dimension reaches **97%**, until that dimension resets.

This is an estimate on the requests-per-minute/tokens-per-day dimensions Groq does not report; on paid tiers configure the real limits, otherwise WorkVault may pause early. A real 429 is always authoritative.

## Tests

`tests/unit/groq-rotation.test.ts` (ordering, skipping, recovery, classification, cooldown math, 97% rule) and `tests/integration/groq.test.ts` (real MongoDB, fake Groq): sequential 1→2→3→4→1→2, concurrency across instances, disabled keys, per-user independence, 429/401/403/5xx/network handling, all-unavailable error, bounded attempts, usage records without key or prompt content.
