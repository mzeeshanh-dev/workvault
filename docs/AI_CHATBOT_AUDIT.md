# AI chatbot audit (29 December 2026)

## Architecture found

One Groq tool-calling loop (`src/modules/assistant/assistant.service.ts`), five read-only tools, MongoDB text
indexes and exact filters (no embeddings), server-side workspace and project scoping, per-record citations,
the last six turns as history. Sources: `ProgressEntry`, `KnowledgeItem`, `DocumentChunk`, `File`,
`ProjectDocument`, `Project`. There is no separate "work log" or "project activity" collection:
progress entries are the only record of work done.

## The reported conversation

Data inspected (read-only, database `test`): one entry, work date 2026-12-29, AI structuring **failed**.
That database held no saved conversation, so the tool calls of the reported chat could not be replayed; the
causes below come from the code and are covered by `tests/integration/assistant-periods.test.ts`.

| Question | Observed | Verdict |
|---|---|---|
| Last week (21–27 Dec) | No entries | **Correct**: nothing is dated in that week. The answer did not say which dates it checked or where the latest entry is. |
| This week (28–29 Dec) | No entries | **Wrong**: the 29 December entry is inside the week. |
| Any progress | Listed voice features and a roadmap | **Partly unsupported**: the stored note mentions neither. |

## Root causes and fixes

| # | Cause | Where | Fix | Test |
|---|---|---|---|---|
| 1 | The prompt gave the date without the weekday; the model computed week boundaries itself. | `assistant.prompts.ts` | Server resolves the period (`lib/time/date-range.ts`) and states exact dates. | `assistant-query.test.ts` |
| 2 | The model's keywords ("work", "week", "progress") filtered out every entry in the period. | `records-search.service.ts` | Generic words are never searched; a period with no keyword match returns the period's entries. | `assistant-periods.test.ts` |
| 3 | The no-tools fallback searched question words with no date filter. | `assistant.service.ts` | Both paths use the same server retrieval. | `assistant.test.ts` |
| 4 | Retrieval depended entirely on the model's tool choice. | `assistant.service.ts` | `evidence.ts` retrieves the needed sources before the model runs. | `assistant-periods.test.ts` |
| 5 | Nothing told the model that a project description is not proof of work. | `assistant.prompts.ts` | Explicit rule. Prompt rules cannot be proven by mocked tests. | none |
| 6 | The same footer appeared under every uncited answer. | `chat-message.tsx` | Shown only for an uncited model answer; answers list what was checked. | manual |
| 7 | Structured fields could keep Urdu or Roman Urdu text. | `progress-enrichment.service.ts` | Prompt requires English; the original note is kept. | not verified with a live model |

## Extraction

Already in place: original text stored before AI runs, atomic lease (idempotent), schema validation,
status and error recorded, retry from the UI, version history. Gap: an entry whose structuring failed has
no work items, blockers or pending list. It is still found by date and text. Fix it with **Retry AI** once a
working Groq key is saved; the automatic retry sweep needs `CRON_SECRET`.

## Not done, and why

- No embeddings or reranking: none of the failures was a semantic-search failure.
- No separate LLM intent-classification call: rules cover the date and source selection without extra tokens.
  Unusual phrasings fall back to the latest entries plus tools.
- "What technical decisions" relies on extracted decisions and documents; there is no decision collection.
- No answer-quality evaluation against a live model (see `AI_CHATBOT_EVALUATION.md`).
