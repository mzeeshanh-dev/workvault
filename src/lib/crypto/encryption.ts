import "server-only";
import crypto from "crypto";
import { AppError } from "@/lib/errors";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // 96 bits recommended for GCM
const AUTH_TAG_LENGTH = 16;

export interface EncryptedData {
  ciphertext: string; // base64
  iv: string; // base64
  tag: string; // base64
  /** Identifier of the key that produced this ciphertext (enables key rotation). */
  version: string;
}

interface Keyring {
  currentId: string;
  keys: Map<string, Buffer>;
}

function parseKey(secret: string): Buffer {
  // 64 hex characters = raw 32-byte key; anything else is stretched with SHA-256.
  if (/^[0-9a-fA-F]{64}$/.test(secret)) {
    return Buffer.from(secret, "hex");
  }
  return crypto.createHash("sha256").update(secret).digest();
}

/**
 * Builds the keyring from the environment.
 *
 * - `APP_ENCRYPTION_KEY`        current key, used for all new encryptions.
 * - `APP_ENCRYPTION_KEY_ID`     identifier stored with each ciphertext (default "v1").
 * - `APP_ENCRYPTION_PREVIOUS_KEYS`  comma-separated `id:key` pairs still accepted for decryption.
 *
 * Rotation: move the old key into PREVIOUS_KEYS, set a new current key + id, then run
 * `npm run keys:rotate` to re-encrypt stored credentials.
 */
function getKeyring(): Keyring {
  const secret = process.env.APP_ENCRYPTION_KEY;
  const currentId = process.env.APP_ENCRYPTION_KEY_ID || "v1";
  const keys = new Map<string, Buffer>();

  if (!secret || secret.startsWith("0123456789abcdef0123456789abcdef")) {
    if (process.env.NODE_ENV === "production") {
      throw new AppError(
        secret
          ? "APP_ENCRYPTION_KEY is still the example value from .env.example. Set a new random key and redeploy."
          : "APP_ENCRYPTION_KEY is not configured",
        500,
        "MISSING_ENCRYPTION_KEY"
      );
    }
    // Deterministic key for local development and tests only.
    keys.set(currentId, crypto.scryptSync("workvault-local-dev-secret-key-32b", "salt", 32));
  } else {
    keys.set(currentId, parseKey(secret));
  }

  const previous = process.env.APP_ENCRYPTION_PREVIOUS_KEYS;
  if (previous) {
    for (const entry of previous.split(",")) {
      const idx = entry.indexOf(":");
      if (idx <= 0) continue;
      const id = entry.slice(0, idx).trim();
      const value = entry.slice(idx + 1).trim();
      if (id && value && !keys.has(id)) keys.set(id, parseKey(value));
    }
  }

  return { currentId, keys };
}

export function currentKeyId(): string {
  return getKeyring().currentId;
}

/**
 * Encrypts a plaintext string using AES-256-GCM with a fresh random 12-byte IV.
 */
export function encrypt(plaintext: string): EncryptedData {
  if (!plaintext) {
    throw new AppError("Cannot encrypt empty string", 400, "INVALID_INPUT");
  }

  const { currentId, keys } = getKeyring();
  const key = keys.get(currentId) as Buffer;
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  let ciphertext = cipher.update(plaintext, "utf8", "base64");
  ciphertext += cipher.final("base64");
  const tag = cipher.getAuthTag();

  return {
    ciphertext,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    version: currentId,
  };
}

/**
 * Decrypts an AES-256-GCM payload with the key named by its `version`.
 * The authentication tag is verified before any plaintext is returned.
 */
export function decrypt(encrypted: EncryptedData): string {
  if (!encrypted || !encrypted.ciphertext || !encrypted.iv || !encrypted.tag) {
    throw new AppError("Malformed encrypted data structure", 400, "DECRYPTION_FAILED");
  }

  const { keys } = getKeyring();
  const key = keys.get(encrypted.version);
  if (!key) {
    throw new AppError(`Encryption key '${encrypted.version}' is not available`, 500, "DECRYPTION_KEY_MISSING");
  }

  try {
    const iv = Buffer.from(encrypted.iv, "base64");
    const tag = Buffer.from(encrypted.tag, "base64");
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

    decipher.setAuthTag(tag);
    let decrypted = decipher.update(encrypted.ciphertext, "base64", "utf8");
    decrypted += decipher.final("utf8");

    return decrypted;
  } catch {
    throw new AppError("Failed to decrypt data: authentication tag mismatch or corrupted ciphertext", 500, "DECRYPTION_AUTH_TAG_FAILED");
  }
}

/**
 * Masks an API key for display, e.g. `gsk_********************abcd`.
 * Only the provider prefix and the last four characters are kept.
 */
export function maskSecret(secret: string): string {
  if (!secret) return "";
  if (secret.length <= 12) return "*".repeat(8);
  const prefix = secret.startsWith("gsk_") ? "gsk_" : secret.slice(0, 3);
  const end = secret.slice(-4);
  const hidden = Math.max(8, Math.min(20, secret.length - prefix.length - 4));
  return `${prefix}${"*".repeat(hidden)}${end}`;
}
