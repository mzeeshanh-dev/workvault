import type { ResourceType, StorageProvider, StoredAsset } from "@/infrastructure/storage/cloudinary";

/**
 * In-memory stand-in for Cloudinary (MOCKED PROVIDER). Mirrors the real responses WorkVault
 * relies on: signed upload fields, `resource` lookups, `destroy` returning "ok" / "not found",
 * and authenticated downloads. Failures can be injected per operation.
 */
export class FakeStorage implements StorageProvider {
  assets = new Map<string, { bytes: Buffer; resourceType: ResourceType; version: string }>();
  destroyed: string[] = [];
  failDestroy = 0;
  failFetch = 0;
  configured = true;

  isConfigured() {
    return this.configured;
  }

  createSignedUpload({ publicId, resourceType }: { publicId: string; assetFolder: string; resourceType: ResourceType }) {
    return { url: `https://fake.cloudinary.test/${resourceType}/upload`, fields: { public_id: publicId, signature: "sig", api_key: "k", timestamp: "1" } };
  }

  /** The fake treats any signature starting with "valid" as a genuine Cloudinary response signature. */
  verifyUploadSignature({ signature }: { publicId: string; version: string; signature: string }) {
    return signature.startsWith("valid");
  }

  /** Simulates the browser's direct upload. */
  put(publicId: string, bytes: Buffer, resourceType: ResourceType = "raw") {
    this.assets.set(publicId, { bytes, resourceType, version: "1700000000" });
  }

  async getAsset(publicId: string, resourceType: ResourceType): Promise<StoredAsset | null> {
    const a = this.assets.get(publicId);
    if (!a) return null;
    return { publicId, assetId: `asset-${publicId.length}`, bytes: a.bytes.length, format: publicId.split(".").pop(), version: a.version, resourceType };
  }

  async deleteAsset(publicId: string): Promise<"deleted" | "not_found"> {
    if (this.failDestroy > 0) {
      this.failDestroy--;
      throw new Error("Cloudinary destroy failed: timeout");
    }
    this.destroyed.push(publicId);
    return this.assets.delete(publicId) ? "deleted" : "not_found";
  }

  createDownloadUrl({ publicId, expiresAt }: { publicId: string; resourceType: ResourceType; format?: string; expiresAt: number }) {
    return `https://fake.cloudinary.test/download?public_id=${encodeURIComponent(publicId)}&expires_at=${expiresAt}&signature=x`;
  }

  async fetchAsset({ publicId, maxBytes }: { publicId: string; resourceType: ResourceType; format?: string; maxBytes: number }): Promise<Buffer> {
    if (this.failFetch > 0) {
      this.failFetch--;
      throw new Error("Cloudinary download failed (HTTP 502)");
    }
    const a = this.assets.get(publicId);
    if (!a) throw new Error("Stored file was not found in Cloudinary");
    if (a.bytes.length > maxBytes) throw new Error("Stored file is larger than the processing limit");
    return a.bytes;
  }
}
