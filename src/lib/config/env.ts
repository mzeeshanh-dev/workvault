import "server-only";
import { AppError } from "@/lib/errors";

/**
 * Centralized server-side configuration.
 *
 * Development and test fall back to local defaults so `npm run dev` works with an empty
 * `.env.local`. In production every secret must be set explicitly and must not be one of
 * the placeholder values shipped in `.env.example`.
 */

const isProduction = () => process.env.NODE_ENV === "production";

const PLACEHOLDER_MARKERS = ["change_this", "your_cloudinary", "0123456789abcdef0123456789abcdef"];

function readSecret(name: string, devFallback: string, minLength = 32): string {
  const value = process.env[name];
  if (value && !PLACEHOLDER_MARKERS.some((m) => value.includes(m))) {
    if (isProduction() && value.length < minLength) {
      throw new AppError(`${name} must be at least ${minLength} characters`, 500, "INSECURE_CONFIGURATION");
    }
    return value;
  }
  if (isProduction()) {
    throw new AppError(value ? `${name} is still a placeholder value. Set a new random one and redeploy.` : `${name} is not configured`, 500, "MISSING_CONFIGURATION");
  }
  return value || devFallback;
}

export const env = {
  get mongoUri(): string {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
      if (isProduction()) throw new AppError("MONGODB_URI is not configured", 500, "MISSING_CONFIGURATION");
      return "mongodb://127.0.0.1:27017/workvault";
    }
    return uri;
  },
  get accessTokenSecret(): string {
    return readSecret("ACCESS_TOKEN_SECRET", "workvault_local_dev_access_token_secret_not_for_prod");
  },
  get accessTokenIssuer(): string {
    return process.env.ACCESS_TOKEN_ISSUER || "workvault";
  },
  get accessTokenAudience(): string {
    return process.env.ACCESS_TOKEN_AUDIENCE || "workvault-users";
  },
  get refreshTokenPepper(): string {
    return readSecret("REFRESH_TOKEN_PEPPER", "workvault_local_dev_refresh_pepper_not_for_prod");
  },
  get appUrl(): string | undefined {
    return process.env.NEXT_PUBLIC_APP_URL || undefined;
  },
  get groqApiBaseUrl(): string {
    return (process.env.GROQ_API_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/+$/, "");
  },
  get groqDefaultModel(): string {
    return process.env.GROQ_DEFAULT_MODEL || "llama-3.3-70b-versatile";
  },
  get groqTimeoutMs(): number {
    return positiveInt(process.env.GROQ_TIMEOUT_MS, 25_000);
  },
  /**
   * Shared secret for the maintenance cron endpoint. Vercel Cron sends it as
   * `Authorization: Bearer <CRON_SECRET>`. Without it the endpoint refuses every request.
   */
  get cronSecret(): string | undefined {
    const value = process.env.CRON_SECRET;
    if (!value || PLACEHOLDER_MARKERS.some((m) => value.includes(m))) return undefined;
    if (isProduction() && value.length < 32) throw new AppError("CRON_SECRET must be at least 32 characters", 500, "INSECURE_CONFIGURATION");
    return value;
  },
  get fileMaxBytes(): number {
    return positiveInt(process.env.FILE_MAX_BYTES, 25 * 1024 * 1024);
  },
  isProduction,
};

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
