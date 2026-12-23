# WorkVault — Product Scope

WorkVault is an engineering work-documentation platform: engineers keep structured project documentation in a rich-text editor, store project files privately, and use their own Groq API keys for AI-assisted rewriting of passages they select.

It is **not** a RAG or chatbot product. See "Postponed" below.

## In scope (this iteration) and status

| Area | Status | Details |
|---|---|---|
| Multi-user auth (register, login, logout, sessions) | Implemented, tested | [AUTHENTICATION_SECURITY.md](AUTHENTICATION_SECURITY.md) |
| Workspaces + RBAC (Owner / Admin / Member / Viewer) | Implemented, tested | Personal workspace on registration; switching; no invitation UI yet |
| Projects (create, edit, archive, delete) | Implemented, tested | [DOCUMENT_MANAGEMENT.md](DOCUMENT_MANAGEMENT.md) |
| Documents (Tiptap JSON, search, filters, archive) | Implemented, tested | [DOCUMENT_MANAGEMENT.md](DOCUMENT_MANAGEMENT.md) |
| Autosave + optimistic concurrency + versions/restore | Implemented, tested | [AUTOSAVE_AND_VERSIONING.md](AUTOSAVE_AND_VERSIONING.md) |
| Export | DOCX + Markdown (server), PDF via browser print | |
| Groq credentials (encrypted, per user, multi-key) | Implemented, tested with mocked provider | [GROQ_CONFIGURATION.md](GROQ_CONFIGURATION.md) |
| AI writing actions in the editor | Implemented, tested with mocked provider | [AI_WRITING_ASSISTANT.md](AI_WRITING_ASSISTANT.md) |
| Groq usage monitoring + quota-group routing (97 %) | Implemented, tested with mocked provider | [GROQ_QUOTA_ROUTING.md](GROQ_QUOTA_ROUTING.md) |
| Private Cloudinary file storage | Implemented, tested with mocked Cloudinary | [CLOUDINARY_STORAGE.md](CLOUDINARY_STORAGE.md) |
| Dashboard from real data | Implemented, tested | |
| Super Admin account administration | Implemented, tested | Suspend/reactivate only; no content access |

"Tested with mocked provider" means no real Groq or Cloudinary account was available during development. See [QA_VERIFICATION_REPORT.md](QA_VERIFICATION_REPORT.md).

## Added on request (2026-11-05)

| Area | Status | Details |
|---|---|---|
| Templates (built-in, custom, uploaded .docx/.md/.txt) and document categories (documentation / stakeholders) | Implemented, tested | `/templates`, project tabs |
| Progress reports (daily/weekly/monthly, configurable columns, AI progress summarizer, PDF/Word export limited to dates that have entries) | Implemented, tested with mocked provider | `/progress/[id]` |
| AI Documenter (unstructured notes → structured sections) | Implemented, tested with mocked provider | Editor → AI assist |
| Records assistant ("Ask AI"): chat over your own documentation and progress, scoped to one project or all, answers only from records with citations | Implemented, tested with mocked provider | [RECORDS_ASSISTANT.md](RECORDS_ASSISTANT.md) |

## Still postponed

Vector databases, embeddings, Qdrant, Ollama pipelines, hybrid retrieval / Reciprocal Rank Fusion. The records assistant uses MongoDB text indexes plus date filters instead.

The RAG-era remnants found in the codebase (`FileExtraction`, `Job` with `embedding_generation`, file `indexingState`, text-extraction dependencies) were removed in this iteration.

## Not built yet (candidates for later)

- Workspace member invitations and role management UI (roles are enforced; only the creator is added today).
- Email verification and password reset.
- Real-time collaborative editing (concurrency is handled by revision checks instead).
