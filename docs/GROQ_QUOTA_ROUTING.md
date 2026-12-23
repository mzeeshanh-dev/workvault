# Groq Quota Groups and Routing

Code: `modules/groq/quota-policy.ts` (pure, unit-tested) and `GroqService.generate` / `selectCredential`.

## Quota groups

Groq rate limits apply per **organization**, so several keys from one organization do not add capacity. Each key belongs to a `QuotaGroup` identified by the organization name the user enters (normalized: "Shared Org" and "shared org" are the same group). Groq does not expose the organization ID in its API, so this grouping is user-declared.

Status is evaluated for the whole group, and therefore applies to all of its keys.

## States

| State | Level | Meaning |
|---|---|---|
| ACTIVE | group | Eligible |
| NEAR_LIMIT | group | A known dimension is ≥ 97 %; paused until that dimension resets |
| COOLDOWN | group | Groq returned 429; paused until `retry-after`, else the relevant reset header, else 60 s |
| INVALID | key | Groq rejected the key (401/403); excluded until a successful connection test |
| DISABLED | key | Switched off by the user |

## 97 % rule

After every response, the group's dimensions are recomputed from the fresh headers (and the configured limits with local counters). If any `used / limit ≥ 0.97`, the group becomes NEAR_LIMIT with `resumeAt` set to that dimension's reset time and a reason such as `requestsPerDay at 98% (provider)`. Groups are also re-evaluated at selection time. Provider data whose reset time has passed is discarded, which is how a group **recovers automatically**.

## Selection

1. Load the user's active, valid keys and their groups.
2. Evaluate every group; persist any status change (including recovery to ACTIVE).
3. Keep ACTIVE groups only. Rank by headroom (1 − highest ratio), then least recently selected.
4. Within the chosen group, use the least recently used key.
5. If none is eligible: 429 `GROQ_QUOTA_EXHAUSTED` with `Retry-After` set to the earliest resume time. No Groq call is made.

## Failure handling (bounded: at most 3 calls per request)

| Groq result | Action | Switch key? |
|---|---|---|
| 429 | Group → COOLDOWN; try the next eligible **group** | Yes (another group) |
| 401 / 403 / `invalid_api_key` | Key → INVALID; try another key | Yes |
| Model not found / decommissioned / terms | Key marked MODEL_UNAVAILABLE; 422 to the user | **No** — a different key would not fix the chosen model |
| Other 4xx (bad request, too large) | 502 `GROQ_BAD_REQUEST` | **No** |
| 5xx / 498 | One retry after 400 ms, then fail | No |
| Network error / timeout | One retry, then 503 `GROQ_UNREACHABLE` | No |

When every failover option is used up, the error that caused the failover is returned (for example the 429), not a generic "no capacity".

## Verified (integration tests, mocked Groq)

98 % RPD → NEAR_LIMIT with reason and reset time → the next request goes to the other organization and the paused key is not called; two keys from the same org form one group and both pause, with zero calls made; 429 with `retry-after: 42` → COOLDOWN ≈ 42 s and same-request failover; the cooling group is skipped next time; recovery after expiry; persistent 503 → exactly 2 calls; model error → 1 call, no failover; bad request → 1 call; invalid key → marked INVALID plus failover. Unit tests cover the exact 96.9 % / 97.0 % boundary, estimated dimensions, stale data, cooldown precedence and ranking.
