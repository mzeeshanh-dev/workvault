import "server-only";
import * as jose from "jose";
import crypto from "crypto";
import { AppError } from "@/lib/errors";
import { env } from "@/lib/config/env";

export interface AccessTokenPayload {
  userId: string;
  sessionId: string;
  role: string;
  email: string;
  activeWorkspaceId?: string;
  iat?: number;
  exp?: number;
  iss?: string;
  aud?: string;
}

const ACCESS_TOKEN_EXPIRY = "10m"; // 10 minutes
export const ACCESS_TOKEN_TTL_SECONDS = 10 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(env.accessTokenSecret);
}

function getIssuer(): string {
  return env.accessTokenIssuer;
}

function getAudience(): string {
  return env.accessTokenAudience;
}

/**
 * Signs an access token (JWT) using JOSE (HS256)
 */
export async function signAccessToken(payload: Omit<AccessTokenPayload, "iat" | "exp" | "iss" | "aud">): Promise<string> {
  const secretKey = getSecretKey();
  return new jose.SignJWT({
    userId: payload.userId,
    sessionId: payload.sessionId,
    role: payload.role,
    email: payload.email,
    activeWorkspaceId: payload.activeWorkspaceId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer(getIssuer())
    .setAudience(getAudience())
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(secretKey);
}

/**
 * Verifies a JWT access token and returns its decoded payload
 */
export async function verifyAccessToken(token: string): Promise<AccessTokenPayload> {
  // Read outside the try: a missing secret is a server configuration error, not a bad token.
  const secretKey = getSecretKey();
  try {
    const { payload } = await jose.jwtVerify(token, secretKey, {
      issuer: getIssuer(),
      audience: getAudience(),
      algorithms: ["HS256"],
    });
    return payload as unknown as AccessTokenPayload;
  } catch (err: unknown) {
    if (err && typeof err === "object" && "code" in err && (err as { code: string }).code === "ERR_JWT_EXPIRED") {
      throw new AppError("Access token expired", 401, "TOKEN_EXPIRED");
    }
    throw new AppError("Invalid access token", 401, "INVALID_TOKEN");
  }
}

/**
 * Generates a cryptographically secure random 32-byte opaque refresh token
 */
export function generateOpaqueRefreshToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Hashes a refresh token using HMAC-SHA256 with REFRESH_TOKEN_PEPPER.
 * Only this hash is stored in the database.
 */
export function hashRefreshToken(rawToken: string): string {
  return crypto.createHmac("sha256", env.refreshTokenPepper).update(rawToken).digest("hex");
}

export const COOKIE_NAMES = {
  ACCESS_TOKEN: "wv_access_token",
  REFRESH_TOKEN: "wv_refresh_token",
} as const;

export const REFRESH_COOKIE_PATH = "/api/v1/auth";

export function getCookieOptions(type: "access" | "refresh") {
  const isProduction = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax" as const,
    path: type === "access" ? "/" : REFRESH_COOKIE_PATH, // refresh cookie only reaches auth endpoints
    maxAge: type === "access" ? ACCESS_TOKEN_TTL_SECONDS : REFRESH_TOKEN_TTL_SECONDS,
  };
}

/** Options that expire a cookie; path must match the path it was set with. */
export function getClearCookieOptions(type: "access" | "refresh") {
  return { ...getCookieOptions(type), maxAge: 0 };
}
