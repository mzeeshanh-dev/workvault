import { describe, it, expect, beforeAll } from "vitest";
import { v2 as cloudinary } from "cloudinary";
import { parseWritingOutput } from "@/modules/ai-writing/ai-writing.service";
import { cloudinaryStorage } from "@/infrastructure/storage/cloudinary";

describe("AI writing structured output validation", () => {
  it("accepts a valid {result} object", () => {
    expect(parseWritingOutput('{"result":"Improved text."}')).toBe("Improved text.");
  });

  it("recovers JSON wrapped in stray prose", () => {
    expect(parseWritingOutput('Sure! {"result": "Clean."} Hope this helps')).toBe("Clean.");
  });

  it.each([
    "not json at all",
    '{"text":"wrong key"}',
    '{"result":""}',
    '{"result": 42}',
    '{"result": "unterminated',
  ])("rejects unusable output: %s", (raw) => {
    expect(parseWritingOutput(raw)).toBeNull();
  });
});

describe("Cloudinary signed uploads (SDK signing, no network)", () => {
  const secret = "unit_test_api_secret_not_real";

  beforeAll(() => {
    process.env.CLOUDINARY_CLOUD_NAME = "unit-cloud";
    process.env.CLOUDINARY_API_KEY = "123456789012345";
    process.env.CLOUDINARY_API_SECRET = secret;
  });

  it("signs private (authenticated) uploads for a server-chosen public_id", () => {
    const upload = cloudinaryStorage.createSignedUpload({
      publicId: "WorkVault/u1/p1/root/abc.pdf",
      assetFolder: "WorkVault/u1/p1/root",
      resourceType: "raw",
    });
    expect(upload.url).toBe("https://api.cloudinary.com/v1_1/unit-cloud/raw/upload");
    expect(upload.fields.type).toBe("authenticated");
    expect(upload.fields.public_id).toBe("WorkVault/u1/p1/root/abc.pdf");
    expect(upload.fields).not.toHaveProperty("api_secret");
    expect(JSON.stringify(upload)).not.toContain(secret);

    const { signature, api_key: _apiKey, ...signed } = upload.fields;
    expect(signature).toBe(cloudinary.utils.api_sign_request(signed, secret));
  });

  it("verifies genuine upload responses and rejects forged ones", () => {
    const publicId = "WorkVault/u1/p1/root/abc.pdf";
    const version = "1730000000";
    const genuine = cloudinary.utils.api_sign_request({ public_id: publicId, version }, secret);
    expect(cloudinaryStorage.verifyUploadSignature({ publicId, version, signature: genuine })).toBe(true);
    expect(cloudinaryStorage.verifyUploadSignature({ publicId: "WorkVault/OTHER/p1/root/abc.pdf", version, signature: genuine })).toBe(false);
    expect(cloudinaryStorage.verifyUploadSignature({ publicId, version, signature: "0".repeat(40) })).toBe(false);
  });

  it("creates expiring private download URLs", () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 300;
    const url = cloudinaryStorage.createDownloadUrl({ publicId: "WorkVault/u1/p1/root/abc.pdf", resourceType: "raw", expiresAt });
    expect(url).toContain("/v1_1/unit-cloud/raw/download");
    expect(url).toContain(`expires_at=${expiresAt}`);
    expect(url).toContain("type=authenticated");
    expect(url).toContain("signature=");
    expect(url).not.toContain(secret);
  });

  it("reports itself unconfigured when credentials are placeholders", () => {
    const saved = process.env.CLOUDINARY_API_SECRET;
    process.env.CLOUDINARY_API_SECRET = "your_cloudinary_api_secret";
    expect(cloudinaryStorage.isConfigured()).toBe(false);
    expect(() => cloudinaryStorage.createSignedUpload({ publicId: "x", assetFolder: "x", resourceType: "raw" })).toThrow(/not configured/);
    process.env.CLOUDINARY_API_SECRET = saved;
  });
});
