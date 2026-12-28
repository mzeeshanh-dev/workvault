import "server-only";
import { v2 as cloudinary } from "cloudinary";
import { ServiceUnavailableError } from "@/lib/errors";

export type ResourceType = "image" | "raw";

export interface StoredAsset {
  publicId: string;
  assetId?: string;
  bytes: number;
  format?: string;
  version: string;
  resourceType: ResourceType;
}

export interface SignedUpload {
  url: string;
  fields: Record<string, string>;
}

/** Storage boundary used by the file service (Cloudinary in production, a fake in tests). */
export interface StorageProvider {
  isConfigured(): boolean;
  createSignedUpload(params: { publicId: string; assetFolder: string; resourceType: ResourceType }): SignedUpload;
  verifyUploadSignature(params: { publicId: string; version: string; signature: string }): boolean;
  getAsset(publicId: string, resourceType: ResourceType): Promise<StoredAsset | null>;
  deleteAsset(publicId: string, resourceType: ResourceType): Promise<"deleted" | "not_found">;
  createDownloadUrl(params: { publicId: string; resourceType: ResourceType; format?: string; expiresAt: number }): string;
  /** Downloads the asset server-side (for text extraction), refusing more than `maxBytes`. */
  fetchAsset(params: { publicId: string; resourceType: ResourceType; format?: string; maxBytes: number }): Promise<Buffer>;
}

const FETCH_TIMEOUT_MS = 20_000;

/** Reads a response body, aborting once it exceeds `maxBytes` (never buffers an oversized file). */
export async function readBounded(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw new Error("Stored file is larger than the processing limit");
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Stored file is larger than the processing limit");
    }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  apiBaseUrl: string;
}

const PLACEHOLDER = /^your_cloudinary/i;

function readConfig(): CloudinaryConfig | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME || process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret || [cloudName, apiKey, apiSecret].some((v) => PLACEHOLDER.test(v))) {
    return null;
  }
  // CLOUDINARY_API_BASE_URL exists only to point the SDK at a local mock in end-to-end tests.
  const apiBaseUrl = (process.env.CLOUDINARY_API_BASE_URL || "https://api.cloudinary.com").replace(/\/+$/, "");
  return { cloudName, apiKey, apiSecret, apiBaseUrl };
}

function configured(): CloudinaryConfig {
  const config = readConfig();
  if (!config) {
    throw new ServiceUnavailableError(
      "File storage is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.",
      "STORAGE_NOT_CONFIGURED"
    );
  }
  cloudinary.config({
    cloud_name: config.cloudName,
    api_key: config.apiKey,
    api_secret: config.apiSecret,
    secure: true,
    upload_prefix: config.apiBaseUrl,
  });
  return config;
}

function isNotFound(err: unknown): boolean {
  const e = err as { error?: { http_code?: number }; http_code?: number };
  return e?.error?.http_code === 404 || e?.http_code === 404;
}

export const cloudinaryStorage: StorageProvider = {
  isConfigured: () => readConfig() !== null,

  createSignedUpload({ publicId, assetFolder, resourceType }) {
    const config = configured();
    const params = {
      timestamp: String(Math.floor(Date.now() / 1000)),
      public_id: publicId,
      asset_folder: assetFolder,
      // Private delivery: assets can only be fetched through signed, expiring URLs.
      type: "authenticated",
      overwrite: "false",
    };
    const signature = cloudinary.utils.api_sign_request(params, config.apiSecret);
    return {
      url: `${config.apiBaseUrl}/v1_1/${config.cloudName}/${resourceType}/upload`,
      fields: { ...params, api_key: config.apiKey, signature },
    };
  },

  verifyUploadSignature({ publicId, version, signature }) {
    const config = configured();
    const expected = cloudinary.utils.api_sign_request({ public_id: publicId, version }, config.apiSecret);
    return typeof signature === "string" && expected === signature;
  },

  async getAsset(publicId, resourceType) {
    configured();
    try {
      const res = await cloudinary.api.resource(publicId, { resource_type: resourceType, type: "authenticated" });
      return {
        publicId: res.public_id,
        assetId: res.asset_id || undefined,
        bytes: Number(res.bytes) || 0,
        format: res.format || undefined,
        version: String(res.version),
        resourceType,
      };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  },

  async deleteAsset(publicId, resourceType) {
    configured();
    const res = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, type: "authenticated", invalidate: true });
    if (res?.result === "ok") return "deleted";
    if (res?.result === "not found") return "not_found";
    throw new Error(`Cloudinary destroy failed: ${res?.result ?? "unknown"}`);
  },

  createDownloadUrl({ publicId, resourceType, format, expiresAt }) {
    configured();
    return cloudinary.utils.private_download_url(publicId, format ?? "", {
      resource_type: resourceType,
      type: "authenticated",
      expires_at: expiresAt,
      attachment: true,
    });
  },

  async fetchAsset({ publicId, resourceType, format, maxBytes }) {
    configured();
    const url = cloudinary.utils.private_download_url(publicId, format ?? "", {
      resource_type: resourceType,
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 120,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (res.status === 404) throw new Error("Stored file was not found in Cloudinary");
      if (!res.ok) throw new Error(`Cloudinary download failed (HTTP ${res.status})`);
      return await readBounded(res, maxBytes);
    } finally {
      clearTimeout(timer);
    }
  },
};
