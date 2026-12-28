/** @type {import('next').NextConfig} */

/** Security headers for every response (API responses also send `Cache-Control: no-store`). */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Node-only packages loaded at runtime instead of being bundled.
  serverExternalPackages: ["@node-rs/argon2", "mongoose", "pdfkit", "mammoth", "unpdf"],
  // pdfkit reads its standard-font metrics from disk at runtime.
  outputFileTracingIncludes: {
    "/api/v1/reports": ["./node_modules/pdfkit/js/data/**"],
  },
  // next/image is not used; disabling the optimizer removes its attack surface.
  images: { unoptimized: true },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    config.resolve.alias.encoding = false;
    return config;
  },
};

export default nextConfig;
