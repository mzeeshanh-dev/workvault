# Cloudinary Private File Storage

Before this iteration the `cloudinary` package was installed but never used. File storage is now implemented in `infrastructure/storage/cloudinary.ts` (adapter behind a `StorageProvider` interface) and `modules/files/file.service.ts`.

## Upload flow (bytes never pass through Next.js)

```
Browser                     WorkVault API                         Cloudinary
  │ POST /projects/:id/files {filename, mimeType, size, folderId?}
  │ ───────────────────────► validate type/size, project + folder ownership
  │                          create File{status: pending, expires 1h}
  │ ◄─────────────────────── { fileId, upload: { url, fields(signed) } }
  │ POST multipart (fields + file) ──────────────────────────────────► stores as type=authenticated
  │ ◄──────────────────────────────────────────────────────────────── { public_id, version, signature }
  │ POST /files/:id/finalize {publicId, version, signature}
  │ ───────────────────────► verify response signature (api_secret)
  │                          fetch the asset via the Admin API → real bytes/format
  │                          size > limit → delete asset, mark failed
  │ ◄─────────────────────── File{status: ready}
```

- **Path**: `WorkVault/{userId}/{projectId}/{folderId|root}/{random}[.ext]`, built from the authenticated user and verified project/folder; never from client input. Folder paths are organization only; authorization is always the MongoDB workspace check.
- **Signed params**: `timestamp`, `public_id`, `asset_folder`, `type=authenticated`, `overwrite=false`. The API secret never leaves the server.
- **Allowed types**: pdf, doc/docx, xls/xlsx, pptx, txt, md, csv, json, zip, png, jpg, webp, gif. Images use `resource_type=image`; everything else `raw` (extension kept in the public ID).
- **Size**: `FILE_MAX_BYTES` (default 25 MB) is checked before signing and again against the size Cloudinary reports.

## Download

`GET /files/:id/download` (any workspace member) returns `cloudinary.utils.private_download_url(…, { type: "authenticated", expires_at: now + 300, attachment: true })`. The URL is signed and expires after **5 minutes**. Assets are never public.

## Delete and cleanup

- Uploader, or a workspace Owner/Admin. The record is marked deleted with `storageCleanupPending: true`, then `uploader.destroy(…, { type: "authenticated", invalidate: true })`. On success the flag is cleared; on failure it stays set.
- Project deletion deletes all its files the same way.
- `npm run storage:cleanup` retries pending deletions and expires abandoned `pending` uploads. It is safe to run repeatedly; schedule it (for example a Vercel Cron job calling a protected route, or CI) if failures are expected.

## UI

- Project → **Files** tab: folders (create, filter, "Unfiled"), multi-file upload with progress, search, download, delete (with confirmation).
- **Vault** page: all files across the workspace's projects.
- If Cloudinary is not configured, a warning explains which variables are missing and uploads are disabled (`GET /files/status`).

## Verification

| Level | What | Provider |
|---|---|---|
| Unit | Upload signature equals SDK `api_sign_request`, secret absent from output; genuine vs forged response signatures; expiring download URL; placeholder detection | Real SDK signing, no network |
| Integration | Path ownership; folder from another project rejected; type/empty/oversize rejected before signing; forged signature and swapped public ID rejected; real size taken from storage; oversize asset deleted; only the uploader can finalize; cross-workspace download/list/delete → 404; members delete own files only; failed deletion flagged then cleared by retry; stale uploads expired | In-memory fake storage |
| E2E | Browser uploads directly to a mock Cloudinary that **verifies WorkVault's upload signature**; finalize uses the real SDK Admin API against the mock; listing; signed download returns the bytes; Vault page; delete | Local HTTPS mock |

**Not verified against a real Cloudinary account** (no credentials were available). Before production, upload, download and delete one file with real credentials (see [TESTING.md](TESTING.md#real-provider-smoke-test)). Cloudinary accounts restrict delivery of PDF/ZIP files by default; this does not apply to `authenticated` + signed `private_download_url` downloads, but should be confirmed on the target account.
