# Database Schema (MongoDB / Mongoose)

Models live in `infrastructure/database/models`. Indexes are synchronized with `npm run db:ensure-indexes` (Mongoose `syncIndexes`: creates missing, drops obsolete). In production `autoIndex` is off, so run that script after deploying schema changes.

Indexes listed are those present after `db:ensure-indexes` on the local database (verified 2026-11-02). `_id` omitted.

## Identity

### `users`
`email` (unique, lowercase), `name`, `passwordHash` (Argon2id), `systemRole` (`USER` | `SUPER_ADMIN`), `status` (`active` | `suspended`), `activeWorkspaceId`, `failedLoginAttempts`, `lockoutUntil`, `lastLoginAt`, timestamps.
Indexes: `email` unique.

### `sessions`
One per sign-in (`tokenFamilyId`). `refreshTokenHash` (HMAC-SHA256 of the current refresh token), `prevRefreshTokenHash` + `graceExpiresAt` + `replacementEncrypted` (15 s concurrency grace), `retiredTokenHashes` (last 50, theft detection), `rotationCount`, `isRevoked`, `revokedReason`, `revokedAt`, `expiresAt`, `lastUsedAt`, `userAgent`, `ipAddress`.
Indexes: `refreshTokenHash` unique, `prevRefreshTokenHash` (sparse), `retiredTokenHashes`, `tokenFamilyId`, `{userId, isRevoked, lastUsedAt}`, TTL on `expiresAt`.

### `workspaces`, `workspacemembers`
Workspace: `name`, `slug`, `ownerId`, `isPersonal`, `settings`. Index `slug`, `{ownerId, isPersonal}`.
Member: `workspaceId`, `userId`, `role` (`WORKSPACE_OWNER` | `WORKSPACE_ADMIN` | `MEMBER` | `VIEWER`). Indexes `{workspaceId, userId}` unique, `userId`.

## Content

### `projects`
`workspaceId`, `createdBy`, `name`, `slug`, `description`, `objectives[]`, `status` (`planning` | `active` | `on_hold` | `completed` | `archived`), `startDate`, `endDate`, `technologies[]`, `stakeholders[]`, `modules[]`.
Indexes: `{workspaceId, slug}` unique, `{workspaceId, status}`, `{workspaceId, createdAt}`.

### `projectdocuments`
| Field | Notes |
|---|---|
| `workspaceId`, `projectId`, `createdBy`, `updatedBy` | Tenant and audit references |
| `title` (≤200), `type` | `type` ∈ general, overview, architecture, decision, meeting, research, progress |
| `content` | Tiptap JSON — **source of truth**, validated (root `doc`, ≤50k nodes, depth ≤40, ≤1 MB) |
| `plainText`, `wordCount` | Always derived server-side from `content` |
| `status` | `draft` / `published` / `archived` (+ `archivedAt`) |
| `revision` | Optimistic-concurrency counter, +1 per persisted change |
| `versionCount`, `lastVersionAt`, `lastVersionHash` | Snapshot bookkeeping (do not change `revision`/`updatedAt`) |

Indexes: `{workspaceId, projectId, status, updatedAt}`, `{workspaceId, status, updatedAt}`.

### `documentversions`
`documentId`, `workspaceId`, `projectId`, `versionNumber` (1, 2, 3 … per document), `revision`, `title`, `content`, `preview`, `wordCount`, `contentHash` (SHA-256 of title+content, dedupe), `reason` (`created` | `checkpoint` | `manual` | `restore` | `before_restore`), `savedBy`, `createdAt`. Legacy `sectionsSnapshot` is read as a fallback only.
Indexes: `{documentId, versionNumber}` unique, `{workspaceId, documentId}`.

## Files

### `folders`
`workspaceId`, `projectId`, `parentFolderId`, `name`, `slug`, `createdBy`. Index `{workspaceId, projectId, parentFolderId, slug}` unique.

### `files`
`originalFilename`, `publicId` (unique; `WorkVault/{userId}/{projectId}/{folderId|root}/{random}[.ext]`), `assetFolder`, `resourceType` (`image` | `raw`), `deliveryType` (`authenticated`), `format`, `mimeType`, `fileSize` (as reported by Cloudinary), `ownerId`, `workspaceId`, `projectId`, `folderId`, `assetVersion`, `status` (`pending` | `ready` | `failed`), `uploadExpiresAt`, `isDeleted`, `deletedAt`, `storageCleanupPending`.
Indexes: `publicId` unique, `{workspaceId, projectId, isDeleted, status, createdAt}`, `{workspaceId, isDeleted, status, createdAt}`, partial `storageCleanupPending: true`.

## Groq

### `groqcredentials` (per user)
`userId`, `label`, `quotaGroupId`, `organizationName`, `encryptedKey {ciphertext, iv, tag, version}` (**`select: false`**), `maskedKey`, `keyFingerprint` (SHA-256, `select: false`, duplicate detection), `preferredModel`, `availableModels[]`, `modelsFetchedAt`, `isActive`, `isValid`, `connectionStatus`, `connectionMessage`, `lastTestedAt`, `lastUsedAt`, `lastErrorAt`.
Indexes: `{userId, keyFingerprint}` unique, `{userId, isActive, isValid}`, `quotaGroupId`.

### `quotagroups` (per user and organization)
`userId`, `organizationId` (normalized label), `name`, `status` (`ACTIVE` | `NEAR_LIMIT` | `COOLDOWN`), `statusReason`, `resumeAt`, `providerSnapshot` (last Groq headers: RPD limit/remaining/reset, TPM limit/remaining/reset, `observedAt`), `configuredLimits` (optional user-entered RPM/RPD/TPM/TPD), `lastSelectedAt`.
Index `{userId, organizationId}` unique.

### `groqusageevents`
One per Groq call: `userId`, `credentialId`, `quotaGroupId`, `aiModel`, `purpose`, `promptTokens`, `completionTokens`, `totalTokens` (as reported by Groq; 0 on failure), `durationMs`, `statusCode`, `outcome`, `errorCode`, `timestamp`.
Indexes: `{userId, timestamp}`, `{quotaGroupId, timestamp}`, TTL 90 days on `timestamp`.

## `auditlogs`
`actorId`, `action`, `targetType`, `targetId`, `workspaceId`, `metadata`, `createdAt`. Indexes `actorId`, `{workspaceId, createdAt}`, `{action, createdAt}`.

## MongoDB ↔ Cloudinary consistency

MongoDB is the source of truth. A file becomes `ready` only after the asset is verified in Cloudinary. Deletion marks the record first, then deletes the asset; failures leave `storageCleanupPending: true` for `npm run storage:cleanup`. Abandoned `pending` uploads expire after one hour and are cleaned by the same script.
