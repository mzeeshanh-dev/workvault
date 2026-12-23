# Environment Variables

Read by `lib/config/env.ts` (and `lib/crypto/encryption.ts`, `infrastructure/storage/cloudinary.ts`). In production (`NODE_ENV=production`), required secrets that are missing, too short (<32 characters) or still the `.env.example` placeholder cause requests to fail with `MISSING_CONFIGURATION` / `INSECURE_CONFIGURATION` instead of falling back.

| Variable | Required in prod | Default (dev only) | Purpose |
|---|---|---|---|
| `NEXT_PUBLIC_APP_URL` | Yes | — | Public base URL; extra allowed CSRF origin |
| `MONGODB_URI` | Yes | `mongodb://127.0.0.1:27017/workvault` | MongoDB connection string |
| `ACCESS_TOKEN_SECRET` | Yes (≥32 chars) | fixed dev value | HS256 signing key for access tokens |
| `ACCESS_TOKEN_ISSUER` | No | `workvault` | JWT `iss` |
| `ACCESS_TOKEN_AUDIENCE` | No | `workvault-users` | JWT `aud` |
| `REFRESH_TOKEN_PEPPER` | Yes (≥32 chars) | fixed dev value | HMAC key for stored refresh-token hashes |
| `APP_ENCRYPTION_KEY` | Yes | derived dev key | AES-256-GCM key for Groq API keys (64 hex chars recommended) |
| `APP_ENCRYPTION_KEY_ID` | No | `v1` | ID stored with each ciphertext |
| `APP_ENCRYPTION_PREVIOUS_KEYS` | Only during rotation | — | `id:key,id:key` accepted for decryption |
| `CLOUDINARY_CLOUD_NAME` | For uploads | — | Falls back to `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` |
| `CLOUDINARY_API_KEY` | For uploads | — | |
| `CLOUDINARY_API_SECRET` | For uploads | — | Server-only; never sent to the browser |
| `FILE_MAX_BYTES` | No | `26214400` (25 MB) | Upload size limit |
| `GROQ_DEFAULT_MODEL` | No | `llama-3.3-70b-versatile` | Preselected model when available to a key |
| `GROQ_TIMEOUT_MS` | No | `25000` | Groq request timeout |
| `GROQ_API_BASE_URL` | No | `https://api.groq.com/openai/v1` | Test/mocking only |
| `CLOUDINARY_API_BASE_URL` | No | `https://api.cloudinary.com` | Test/mocking only |

Test-only: `MONGODB_TEST_URI`, `E2E_MONGODB_URI` (see [TESTING.md](TESTING.md)).

Removed: `REFRESH_TOKEN_ENCRYPTION_KEY` (was a silent encryption-key fallback), `CRON_SECRET` and `SUPERADMIN_BOOTSTRAP_SECRET` (unused), `GROQ` server keys (users bring their own).

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # token secret / pepper
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"         # APP_ENCRYPTION_KEY
```

Use different values for development, preview and production.
