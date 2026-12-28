import "server-only";
import crypto from "crypto";
import { AppError } from "@/lib/errors";

let argon2Module: typeof import("@node-rs/argon2") | null = null;

async function getArgon2() {
  if (!argon2Module) {
    try {
      argon2Module = await import("@node-rs/argon2");
    } catch {
      argon2Module = null;
    }
  }
  return argon2Module;
}

/**
 * Hashes a plaintext password using Argon2id (or secure scrypt fallback).
 */
export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length < 8) {
    throw new AppError("Password must be at least 8 characters long", 400, "WEAK_PASSWORD");
  }

  const argon2 = await getArgon2();
  if (argon2) {
    return argon2.hash(password, {
      memoryCost: 19456, // 19 MiB
      timeCost: 2,
      outputLen: 32,
      parallelism: 1,
    });
  }

  // Cryptographic fallback using Node scrypt
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.scrypt(password, salt, 64, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt}:${derivedKey.toString("hex")}`);
    });
  });
}

/**
 * Verifies a plaintext password against a stored hash.
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) return false;

  if (hash.startsWith("scrypt:")) {
    const parts = hash.split(":");
    if (parts.length !== 3) return false;
    const [, salt, expectedKeyHex] = parts;

    return new Promise((resolve) => {
      crypto.scrypt(password, salt, 64, (err, derivedKey) => {
        if (err) return resolve(false);
        const expectedKey = Buffer.from(expectedKeyHex, "hex");
        resolve(crypto.timingSafeEqual(derivedKey, expectedKey));
      });
    });
  }

  const argon2 = await getArgon2();
  if (argon2) {
    try {
      return await argon2.verify(hash, password);
    } catch {
      return false;
    }
  }

  return false;
}

