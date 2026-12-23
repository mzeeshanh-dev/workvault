# Records Assistant ("Ask AI")

A chat page (`/assistant`) that answers questions about your own projects using only what is saved in WorkVault: progress entries, documentation sections and project details. It uses your own Groq keys (quota-aware routing applies).

## How an answer is produced

1. **Plan** (`assistant:plan`, ≤300 tokens): Groq turns the question into English search keywords and a date range, resolving "today/aj", "yesterday/kal", "last week/pichle hafte", "last month" against your local date (from your time zone). If the plan is unusable, keywords are extracted locally.
2. **Retrieve** (MongoDB, no embeddings):
   - Scope = the project chosen in the dropdown, or all projects in the active workspace. Project IDs from other workspaces are rejected.
   - Progress entries: every entry in the date range (if one was asked about), otherwise text search on `searchText` (all column values).
   - Documentation: text search on title/plain text, then the best-matching **sections** (split at headings).
   - Project details (name, status, description, technologies).
   - Text indexes `progress_text` / `document_text` are created by `npm run db:ensure-indexes`; if missing, escaped regex search is used instead.
   - Context is bounded to ~12,000 characters.
3. **Answer** (`assistant:answer`, ≤1,500 tokens): Groq gets numbered sources `[S1]…` with project, report, work date and logged timestamp, and must cite them, never invent, and say when the records do not contain the answer.
4. **Validate**: JSON with Zod; citations to sources that were not provided are removed. If a date range has no records, the assistant says so **without calling the model**.

The last 6 messages are passed as context, so follow-up questions work. Conversations are stored per user (`ChatConversation`, last 200 messages) and can be deleted.

## Limits

- 20 questions per minute per user; questions ≤ 2,000 characters.
- Keyword search finds records that share words with the question (the planner adds English synonyms). It is not semantic search.
- Verified against a mocked Groq API only (tests/integration/assistant.test.ts, E2E); answer quality with real models has not been evaluated.
