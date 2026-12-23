# Groq Credential Security

## Encryption (`lib/crypto/encryption.ts`, server-only)

- AES-256-GCM, a new 12-byte random IV per encryption, 16-byte authentication tag verified before any plaintext is returned.
- Stored as `{ ciphertext, iv, tag, version }`. `version` is the **key ID** that encrypted it.
- Key: `APP_ENCRYPTION_KEY` (64 hex characters = raw 32 bytes; any other string is stretched with SHA-256). Production refuses to start encryption without it, or with the example placeholder.
- The previous silent fallback to `REFRESH_TOKEN_ENCRYPTION_KEY` was removed.

## Key rotation

```
APP_ENCRYPTION_PREVIOUS_KEYS=v1:<old key>
APP_ENCRYPTION_KEY=<new key>
APP_ENCRYPTION_KEY_ID=v2
npm run keys:rotate      # re-encrypts every credential not yet on v2
# when it reports "Remaining on old keys: 0", remove APP_ENCRYPTION_PREVIOUS_KEYS
```

Decryption picks the key by ID, so old and new ciphertexts both work during the transition (unit-tested).

## Exposure controls

| Where | Control |
|---|---|
| MongoDB | `encryptedKey` and `keyFingerprint` are `select: false`; read only by `selectCredential`, `testCredential`, `refreshModels` and the rotation script |
| API responses | Only `maskedKey` and metadata (`SAFE_CREDENTIAL_FIELDS`). Integration test asserts the raw key, `ciphertext` and `keyFingerprint` never appear in the response body |
| Browser | Key is sent once over HTTPS in the add request, never returned; input is `type="password"` with `autocomplete="new-password"`; the form is cleared after saving; nothing goes to storage |
| Logs | The logger redacts keys containing `key`, `token`, `secret`, `credential`, `password`, `authorization`, `cookie`; Groq error messages are truncated and never include the key |
| Client bundle | Crypto/DB modules are `server-only`; production bundle scanned with no matches |
| Ownership | Every credential query is filtered by `userId`; other users get 404 |
