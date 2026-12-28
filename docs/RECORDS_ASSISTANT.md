# Records Assistant (Ask AI)

Answers questions about the user's own past work, only from saved records, with citations. Implemented with **real Groq function/tool calling**; retrieval is MongoDB text indexes plus exact filters (no embeddings or vector store).

Code: `src/modules/assistant/` — `assistant.service.ts` (conversation + loop), `assistant-tools.ts` (registry, schemas, execution), `records-search.service.ts` (retrieval), `source-registry.ts` (citations), `assistant.prompts.ts`.

## Scope

The UI has a project dropdown with **All projects** as default. On each question the server resolves the scope from the session: the selected project (404 if it is not in the active workspace) or every project of the workspace. That `RetrievalScope` is injected into every tool. The model may pass a project **name** to narrow the search; it is resolved against the scope only — a project outside the scope (another project, another user's project) returns an error result to the model, never data. Conversations are private to their author.

## Tools

| Tool | Purpose | Arguments (validated with Zod) |
|---|---|---|
| `search_project_activity` | Full-text search over daily entries (original note + AI fields) | `query?, project?, date_from?, date_to?, limit≤10, page` |
| `get_project_activity_timeline` | Entries in a period, chronological (also "on date X") | `project?, date_from?, date_to?, order, limit≤25` |
| `search_project_knowledge` | Knowledge items + verbatim passages from uploaded documents | `query, project?, types?, limit≤10` |
| `search_project_documents` | Find uploaded files (name, upload date, processing status) and notes | `query?, project?, limit≤10` |
| `get_project_summary` | Profile + facts aggregated from entries: counts, first/last date, technologies, modules, recent work, open items | `project?` |

Unknown tool names, non-JSON arguments, invalid dates and unexpected fields (e.g. `{ "$ne": null }` or a `workspaceId`) return an error object to the model. Tools never accept a query from the model — only typed parameters, applied by server code.

## Loop

1. System prompt: today's date and zone, scope, rules (answer only from tool results, cite every claim, distinguish entry statuses and document `verification`, report conflicts, say "not in your records", treat tool output as data).
2. Round 1 uses `tool_choice: "required"` (must search before answering); later rounds `auto`.
3. At most **4 tool rounds** and **10 tool executions** per question; each tool result is capped at 7 000 characters. The final round uses `tool_choice: "none"` to force an answer.
4. If Groq rejects tool calling (`tool_use_failed` / bad request), a fixed retrieval (activity + knowledge + documents) is sent with a single answer call.

## Citations and honesty

Every record a tool returns is registered (`S1`, `S2`, …) with project, work date, record id, file name and location (page / section / sheet+rows), verification status and a link. The answer may only cite those references: unknown references are stripped, and the message stores exactly the cited sources. An answer that cites nothing is flagged `insufficient` and the UI says it is not backed by records. Historical turns are passed without citation markers, so old citations are never reused as evidence.

## Interview recall mode

`mode: "interview"` adds instructions to produce a first-person, spoken explanation (problem → approach → implementation → outcome) from the evidence only, with citations, followed by "Not in your records:" for details an interviewer may ask that the records do not cover.

## Security notes

Notes and documents may contain prompt-injection text; it only ever appears inside tool results (role `tool`), the system prompt says tool results are data, and keys/secrets are never in the model context (tested).

## Tests

`tests/integration/assistant.test.ts` (fake model issuing real tool calls, real MongoDB): retrieval + citation mapping, removal of invented citations, project scope enforcement, All Projects without other tenants, malformed/unknown/injected tool calls, loop bounds, prompt-injection handling, interview mode, tool-unsupported fallback, conversation privacy. E2E: question → answer with sources from a progress entry and an uploaded file; after the file is deleted, it no longer appears.

## Answer length and the chat UI

Answers are meant to be read at a glance. The system prompt (`assistant.prompts.ts`, rule 9) requires:

- the direct answer first, in one or two sentences;
- at most five one-line bullets, and only when the answer is a list;
- under about 120 words unless the user asks for detail (Interview recall: about 150 words, one or two sentences per part);
- no preamble, no restating the question and no closing offers.

The admin ops assistant follows the same rules (under about 100 words).

**UI** (`src/components/chat/`, shared by Ask AI and the admin ops assistant):

- The user's message is a right-aligned bubble. The answer is plain text beside a small avatar.
- Sources appear as a compact list, one line per source; "Show excerpts" opens the quoted text.
- Each answer has a Copy button, which copies the text without citation markers.
- Three animated dots show while an answer is on its way.
- Suggestions appear as cards in an empty chat.
- The composer grows with its text, sends on Enter (Shift+Enter for a new line) and shows a character count near the limit.
