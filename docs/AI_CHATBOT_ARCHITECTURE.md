# AI chatbot architecture

```
question
 → understandQuery      intent, period, project, topic words, follow-up   (query-understanding.ts)
 → gatherEvidence       entries, notes/files changed, profiles, documents (evidence.ts)
 → empty period?        fixed answer from the database, no model call
 → Groq                 system prompt + history + records; tools only for gaps
 → citations checked    unknown [S#] removed; grounding and coverage stored
```

## Periods
Calendar dates in the user's time zone, both ends inclusive. Weeks are Monday to Sunday. `workDate` is a
date-only string, so it is compared as a string. File and note timestamps use `[start, next day)` UTC bounds.
"Recently" means the last 7 days and the answer says so.

## Retrieval by intent
| Intent | Sources |
|---|---|
| activity | entries (25 newest in the period, or newest overall); notes and files changed in the period |
| open_items | the above plus project profiles with open items |
| decisions, overview | the above plus project profiles |
| any question with topic words and no period | plus document knowledge, notes and files |

A source that throws is reported as `failed`, never as empty. Evidence is capped at 11,000 characters,
dropping the oldest entries and saying so.

## Tools
`search_project_activity`, `get_project_activity_timeline`, `search_project_knowledge`,
`search_project_documents`, `get_project_summary`. Arguments are validated; the project can only be
narrowed within the session's scope. At most 4 rounds and 10 calls.

## Stored per answer
`sources` (cited only), `grounding` (`records`, `none-found`, `retrieval-failed`, `uncited`), `searched`
(source, status, count), `toolsUsed`. The conversation keeps `context` (intent and period) for follow-ups.

## Logging
One `Assistant answered` line: conversation id, intent, period, follow-up flag, source coverage, tools,
grounding, duration. No question or record text. Token usage is in the Groq usage events.
