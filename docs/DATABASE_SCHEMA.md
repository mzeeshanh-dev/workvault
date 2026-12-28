# Database Schema (MongoDB / Mongoose 9)

All tenant data carries `workspaceId`; every query is filtered by it. Indexes are defined in the schemas and applied with `npm run db:ensure-indexes` (production runs with `autoIndex: false`). Run `npm run db:migrate` once when upgrading an existing database.

## Relationships

```
User ─┬─ WorkspaceMember ── Workspace ── Project ─┬─ ProgressEntry ── ProgressEntryVersion
      │                                           ├─ File ─┬─ DocumentChunk   (owned by the file)
      │                                           │        └─ KnowledgeItem   (owned by the file)
      │                                           ├─ ProjectDocument ── DocumentVersion  (notes)
      │                                           └─ Folder
      ├─ GroqCredential ── QuotaGroup        (personal, not per workspace)
      ├─ GroqRotationCursor, GroqUsageEvent  (personal)
      └─ ChatConversation (per user + workspace; messages embed their cited sources)
RateLimitBucket, Session, AuditLog, DocumentTemplate
```

## Progress

**ProgressEntry** — `workspaceId, projectId, createdBy, updatedBy, originalInput (≤ 20 000, never overwritten by AI), workDate (YYYY-MM-DD in the author's zone), timezone (IANA), occurredAt (UTC), tags[], idempotencyKey?, insights{summary, description, workItems[{text, status: implemented|in_progress|investigated|planned|unresolved}], accomplishments[], featuresImplemented[], bugsFixed[], problemsInvestigated[], solutionsApplied[], modulesAffected[], apisAffected[], technologies[], databaseChanges[], decisions[], blockers[], pendingWork[], followUps[], keywords[]}, enrichment{status: pending|processing|completed|failed|skipped, attempts, model, error, errorCode, leaseUntil, lastAttemptAt, completedAt, sourceRevision}, revision, searchText (derived)`.

| Index | Purpose |
|---|---|
| `{workspaceId, projectId, workDate:-1, createdAt:-1}` | project timeline, reports |
| `{workspaceId, workDate:-1, createdAt:-1}` | all-project timeline, dashboard |
| `{enrichment.status, enrichment.leaseUntil}` | retry sweeps |
| `{createdBy, idempotencyKey}` unique, partial (string keys only) | duplicate-submission protection |
| text `progress_entry_text` on `searchText` | full-text search (English stemming) |

**ProgressEntryVersion** — snapshot of `originalInput, workDate, tags, summary` before each edit; unique `{entryId, revision:-1}` (also serializes concurrent edits).

## Documents

**File** — `originalFilename, extension, publicId (server-generated, unique), assetId, assetFolder, resourceType (raw|image), deliveryType (authenticated), format, mimeType (canonical for the extension), fileSize (from Cloudinary), checksum (server SHA-256), clientChecksum, ownerId, workspaceId, projectId, folderId, assetVersion, status (pending|ready|failed), uploadExpiresAt, lifecycle (active|deletion_pending|storage_deleted|deleted), ingestion{status: not_applicable|queued|processing|completed|no_text|duplicate|failed, knowledgeStatus, attempts, error, errorCode, leaseUntil, startedAt, completedAt, pageCount, chunkCount, knowledgeCount, charCount, truncated, model}, deletion{requestedAt, requestedBy?, attempts, lastError, storageDeletedAt, completedAt}`.

Indexes: `{workspaceId, projectId, lifecycle, status, createdAt:-1}`, `{workspaceId, lifecycle, status, createdAt:-1}`, partial `{workspaceId, projectId, checksum}` and `{…, clientChecksum}` (duplicates), `{lifecycle, updatedAt}` (deletion sweep), `{ingestion.status, ingestion.leaseUntil}` (ingestion sweep), text on `originalFilename`.

**DocumentChunk** — `workspaceId, projectId, fileId, ordinal, text (≤ 1 800 chars), location{label, page?, section?, sheet?, rowStart?, rowEnd?}`. Unique `{fileId, ordinal}`; `{workspaceId, projectId}`; text `chunk_text`.

**KnowledgeItem** — `workspaceId, projectId, fileId (single owning source), type (implemented|planned|proposed|decision|bug_and_fix|technical_detail|api|database|technology|milestone|pending|reference), statement, excerpt (verbatim or empty), location, verification (documented_claim|stated|intent|uncertain), confidence, topics[], aiModel`. Indexes `{fileId}`, `{workspaceId, projectId, type}`, weighted text `knowledge_text` (statement 5, topics 4, excerpt 1). Each item has exactly one source, so deleting a file removes exactly its knowledge.

## AI

**GroqCredential** — `userId, label, quotaGroupId, organizationName, encryptedKey{ciphertext, iv, tag, version} (select:false), maskedKey, keyFingerprint (SHA-256, select:false), preferredModel, availableModels[], isActive, isValid, connectionStatus (… | FORBIDDEN), connectionMessage, lastTestedAt, lastUsedAt, lastErrorAt, cooldownUntil, cooldownReason, consecutiveFailures`. Unique `{userId, keyFingerprint}`.

**QuotaGroup** — keys of one Groq organization: `status (ACTIVE|NEAR_LIMIT|COOLDOWN), resumeAt, providerSnapshot (rate-limit headers), configuredLimits`. Unique `{userId, organizationId}`.

**GroqRotationCursor** — `{userId (unique), counter}`; `$inc` gives each request its round-robin turn.

**GroqUsageEvent** — one per HTTP call: `userId, credentialId, quotaGroupId, aiModel, purpose, promptTokens, completionTokens, totalTokens, durationMs, statusCode, outcome (success|rate_limited|invalid_key|forbidden|model_error|provider_error|network_error|invalid_output), errorCode, attempt, timestamp`. No prompt content or keys. TTL 90 days.

**ChatConversation** — `userId, workspaceId, title, projectIds[] (empty = all), messages[{role, content, sources[{ref, kind: progress|knowledge|document_chunk|file|note|project, title, projectId, projectName, date, timestamp, recordId, fileName, location, verification, href, excerpt}], insufficient, toolsUsed[], mode}]`. Index `{userId, workspaceId, updatedAt:-1}`.

## Platform

**RateLimitBucket** — `{key, windowStart}` unique, `count`, TTL on `expiresAt`.

Unchanged from the previous iteration: User (incl. `timezone`, lockout fields), Session (hashed refresh tokens, rotation and reuse detection), Workspace, WorkspaceMember, Project (+ `repositoryUrl`, `deploymentUrl`), ProjectDocument, DocumentVersion, Folder, DocumentTemplate, AuditLog.

## Transactions

None are required. Cross-system consistency (Cloudinary ↔ MongoDB) uses idempotent state machines; concurrency uses atomic conditional updates (`findOneAndUpdate` with state/revision filters) and unique indexes. This works on Atlas replica sets and on a standalone local `mongod`.
