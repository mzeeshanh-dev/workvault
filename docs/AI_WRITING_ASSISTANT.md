# AI Writing Assistant

A single-shot rewrite tool in the editor. It is **not** a chatbot: no conversation, no history, no retrieval over other documents.

## Actions (`lib/ai/writing-actions.ts`)

| Action | Output budget | Temperature |
|---|---|---|
| Improve wording | 1500 tokens | 0.3 |
| Make professional | 1500 | 0.3 |
| Summarize | 600 | 0.2 |
| Fix grammar | 1500 | 0 |
| Make concise | 1200 | 0.2 |
| Progress summary (rough notes → status update) | 1000 | 0.3 |

## Workflow

1. The user writes, then selects text, or places the cursor in a paragraph or heading (that block is used). The menu shows what will be processed and its length.
2. **AI assist → action** sends only that passage, max **8,000 characters**, to `POST /api/v1/ai/writing` with the document ID. The server checks the document belongs to the active workspace and the user may write. Nothing else from the document or project is sent.
3. The server calls Groq through quota-aware routing with `response_format: json_object`.
4. A dialog shows the **original** and the **proposal** side by side. The proposal is editable.
5. **Reject** closes the dialog; the document is untouched. **Try again** re-runs. **Accept & replace** replaces the passage, only if it is still unchanged at the same position (otherwise nothing is replaced and the user is told why).
6. The replacement is ordinary editing, so autosave persists it, and undo (Ctrl+Z) reverts it.

Generation never runs on keystrokes or automatically. A per-user limit of 20 requests/minute guards against accidental bursts.

## Prompting and validation (`modules/ai-writing/ai-writing.service.ts`)

The system prompt requires the model to use only facts in the passage, never invent achievements, metrics, dates, names or completed work, keep pending work pending, keep identifiers/code/numbers unchanged, keep the language, treat the passage as data (prompt-injection guard), and return `{"result": "..."}`.

Server-side validation:
- The output must parse as JSON and match `z.object({ result: z.string().min(1).max(20000) })`; JSON wrapped in prose is recovered.
- `finish_reason: "length"` (truncated) → `AI_OUTPUT_TRUNCATED`; no partial text is returned.
- Invalid output → `AI_INVALID_OUTPUT`; the usage event is marked `invalid_output` (tokens still counted).

The proposal is inserted as plain text nodes (paragraphs split on blank lines), never parsed as HTML.

## Errors shown to the user

No key configured (with a link to settings), model unavailable (with a link), quota exhausted or rate limited (with the retry time), provider/network errors, invalid or truncated output. Every error states that no changes were made.

## Verification

- Integration (mocked Groq): proposal returned; only the selected text sent; output budget applied; the anti-fabrication prompt present; the document is not modified by a proposal; malformed and truncated output rejected and recorded; input bound; cross-workspace document rejected before any Groq call.
- E2E (browser, mocked Groq): the "progress summary" proposal is shown, **Reject leaves the original text exactly as it was**; a select-all → "make professional" proposal is edited by the user, accepted, replaces the text, autosaves and persists in MongoDB; usage events appear in the dashboard.
- Not verified against real Groq output quality (no key available). See [TESTING.md](TESTING.md#real-provider-smoke-test).
