# AI chatbot evaluation

Run: `npm test` (needs a local MongoDB; Groq is mocked).

## Covered by deterministic tests
| Area | File |
|---|---|
| Today, yesterday, this/last week and month, last N days, since, between, named month, Sunday/month/year edges | `tests/unit/assistant-query.test.ts` |
| Generic words are not searched; follow-up period; project named in the question | same |
| The reported questions; empty period; follow-up; failed source | `tests/integration/assistant-periods.test.ts` |
| Citations, unknown citations, project scope, other workspaces, bad tool arguments, loop bound, injection, fallback | `tests/integration/assistant.test.ts` |

## Not covered
Mocked tests check what the model is given, not what it writes. Factuality, completeness, answer language,
English-only extraction and latency have not been measured against live Groq.

## Manual live check
With a real key, ask each of these and compare with the records:
1. What did I work on this week? / last week? / yesterday?
2. What progress did I make? (must not list features only named in the project description)
3. Which of those is still incomplete?
4. Why did we choose this database? (with no record of it, it must say so)
5. Save a Roman Urdu note, then check the structured summary and work items are English.
