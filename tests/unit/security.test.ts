import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { encrypt, decrypt, maskSecret } from "@/lib/crypto/encryption";
import { validateOrigin } from "@/lib/security/csrf";
import { escapeRegex, containsRegex } from "@/lib/validation";
import {
  signAccessToken,
  verifyAccessToken,
  generateOpaqueRefreshToken,
  hashRefreshToken,
} from "@/lib/security/tokens";
import { hashPassword, verifyPassword } from "@/lib/security/password";
import { checkRateLimit } from "@/lib/security/rate-limit";

describe("AES-256-GCM Encryption", () => {
  it("should encrypt and decrypt plaintext accurately", () => {
    const rawApiKey = "gsk_test1234567890abcdefghijklmnopqrstuvwxyz";
    const encrypted = encrypt(rawApiKey);

    expect(encrypted.ciphertext).toBeDefined();
    expect(encrypted.iv).toBeDefined();
    expect(encrypted.tag).toBeDefined();
    expect(encrypted.version).toBe(process.env.APP_ENCRYPTION_KEY_ID);
    expect(encrypted.ciphertext).not.toBe(rawApiKey);

    const decrypted = decrypt(encrypted);
    expect(decrypted).toBe(rawApiKey);
  });

  it("should generate unique IV for every encryption of identical plaintext", () => {
    const text = "sample_secret_key";
    const enc1 = encrypt(text);
    const enc2 = encrypt(text);

    expect(enc1.iv).not.toBe(enc2.iv);
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);
    expect(decrypt(enc1)).toBe(text);
    expect(decrypt(enc2)).toBe(text);
  });

  it("should fail decryption if auth tag is tampered with", () => {
    const encrypted = encrypt("secret_data");
    const tampered = {
      ...encrypted,
      tag: Buffer.from("tampered_auth_tag_16b!").toString("base64"),
    };
    expect(() => decrypt(tampered)).toThrow();
  });

  it("should mask keys keeping only the provider prefix and last four characters", () => {
    const key = "gsk_abcdefghijklmnopqrstuvwxyz0123456789WXYZ";
    const masked = maskSecret(key);
    expect(masked).toMatch(/^gsk_\*{8,20}WXYZ$/);
    expect(masked).not.toContain("abcdefgh");
    expect(maskSecret("short")).toBe("********");
  });

  it("should record the key id and decrypt with a previous key after rotation", () => {
    const original = { key: process.env.APP_ENCRYPTION_KEY, id: process.env.APP_ENCRYPTION_KEY_ID };
    try {
      const encryptedWithOld = encrypt("gsk_rotation_test_value_123456");
      expect(encryptedWithOld.version).toBe("test-v1");

      process.env.APP_ENCRYPTION_PREVIOUS_KEYS = `test-v1:${original.key}`;
      process.env.APP_ENCRYPTION_KEY = "f".repeat(64);
      process.env.APP_ENCRYPTION_KEY_ID = "test-v2";

      expect(decrypt(encryptedWithOld)).toBe("gsk_rotation_test_value_123456");
      expect(encrypt("gsk_rotation_test_value_123456").version).toBe("test-v2");

      delete process.env.APP_ENCRYPTION_PREVIOUS_KEYS;
      expect(() => decrypt(encryptedWithOld)).toThrow(/not available/);
    } finally {
      process.env.APP_ENCRYPTION_KEY = original.key;
      process.env.APP_ENCRYPTION_KEY_ID = original.id;
      delete process.env.APP_ENCRYPTION_PREVIOUS_KEYS;
    }
  });

  it("should refuse to run without an encryption key in production", () => {
    const saved = { key: process.env.APP_ENCRYPTION_KEY, env: process.env.NODE_ENV };
    try {
      delete process.env.APP_ENCRYPTION_KEY;
      (process.env as Record<string, string>).NODE_ENV = "production";
      expect(() => encrypt("x")).toThrow(/APP_ENCRYPTION_KEY/);
    } finally {
      process.env.APP_ENCRYPTION_KEY = saved.key;
      (process.env as Record<string, string | undefined>).NODE_ENV = saved.env;
    }
  });
});

describe("JWT & Refresh Tokens (JOSE & Opaque)", () => {
  it("should sign and verify valid access tokens", async () => {
    const payload = {
      userId: "user_123",
      sessionId: "session_456",
      role: "WORKSPACE_OWNER",
      email: "engineer@workvault.dev",
      activeWorkspaceId: "ws_789",
    };

    const token = await signAccessToken(payload);
    expect(token).toBeDefined();
    expect(typeof token).toBe("string");

    const decoded = await verifyAccessToken(token);
    expect(decoded.userId).toBe(payload.userId);
    expect(decoded.sessionId).toBe(payload.sessionId);
    expect(decoded.role).toBe(payload.role);
    expect(decoded.email).toBe(payload.email);
    expect(decoded.iss).toBe("workvault");
    expect(decoded.aud).toBe("workvault-users");
  });

  it("should reject invalid JWT tokens", async () => {
    await expect(verifyAccessToken("invalid.malformed.token")).rejects.toThrow();
  });

  it("should generate 32-byte cryptographically secure opaque refresh tokens", () => {
    const token1 = generateOpaqueRefreshToken();
    const token2 = generateOpaqueRefreshToken();
    expect(token1).toHaveLength(43); // 32 bytes in base64url is 43 chars
    expect(token1).not.toBe(token2);
  });

  it("should produce deterministic HMAC-SHA256 hash for identical refresh token", () => {
    const raw = "my_refresh_token_string";
    const hash1 = hashRefreshToken(raw);
    const hash2 = hashRefreshToken(raw);
    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64); // 32 bytes hex
  });
});

describe("Password Hashing & Verification", () => {
  it("should hash and verify passwords correctly", async () => {
    const password = "SuperSecretEngineeringPassword123!";
    const hash = await hashPassword(password);

    expect(hash).toBeDefined();
    expect(hash).not.toBe(password);

    const isValid = await verifyPassword(password, hash);
    expect(isValid).toBe(true);

    const isInvalid = await verifyPassword("WrongPassword123!", hash);
    expect(isInvalid).toBe(false);
  });

  it("should reject passwords shorter than 8 characters", async () => {
    await expect(hashPassword("short")).rejects.toThrow();
  });
});

describe("Rate Limiter", () => {
  it("should allow requests within limit and throttle when exceeded", () => {
    const id = `test_ip_${Date.now()}`;
    const opts = { windowMs: 5000, max: 3, keyPrefix: "unit" };

    const res1 = checkRateLimit(id, opts);
    expect(res1.remaining).toBe(2);

    const res2 = checkRateLimit(id, opts);
    expect(res2.remaining).toBe(1);

    const res3 = checkRateLimit(id, opts);
    expect(res3.remaining).toBe(0);

    expect(() => checkRateLimit(id, opts)).toThrow();
  });
});


describe("CSRF origin validation", () => {
  const make = (method: string, headers: Record<string, string>) =>
    new NextRequest("http://localhost:3000/api/v1/projects", { method, headers: { host: "localhost:3000", ...headers } });

  it("allows safe methods without an Origin", () => {
    expect(() => validateOrigin(make("GET", { cookie: "wv_access_token=x" }))).not.toThrow();
  });

  it("allows same-origin mutations", () => {
    expect(() => validateOrigin(make("POST", { origin: "http://localhost:3000", cookie: "wv_access_token=x" }))).not.toThrow();
  });

  it("rejects cross-origin mutations", () => {
    expect(() => validateOrigin(make("POST", { origin: "https://evil.example", cookie: "wv_access_token=x" }))).toThrow(/CSRF/);
  });

  it("rejects Sec-Fetch-Site: cross-site", () => {
    expect(() => validateOrigin(make("DELETE", { "sec-fetch-site": "cross-site", origin: "http://localhost:3000" }))).toThrow(/CSRF/);
  });

  it("rejects cookie-authenticated mutations with neither Origin nor Referer", () => {
    expect(() => validateOrigin(make("PATCH", { cookie: "wv_access_token=x" }))).toThrow();
  });

  it("falls back to Referer when Origin is absent", () => {
    expect(() => validateOrigin(make("POST", { referer: "http://localhost:3000/projects", cookie: "wv_access_token=x" }))).not.toThrow();
    expect(() => validateOrigin(make("POST", { referer: "https://evil.example/x", cookie: "wv_access_token=x" }))).toThrow();
  });
});

describe("Regex escaping for search input", () => {
  it("escapes regex metacharacters", () => {
    expect(escapeRegex("a.b*c(d)")).toBe(String.raw`a\.b\*c\(d\)`);
  });

  it("treats user input literally", () => {
    const re = containsRegex("(a+)+$");
    expect(re.test("xx(a+)+$yy")).toBe(true);
    expect(re.test("aaaa")).toBe(false);
  });
});
