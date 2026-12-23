/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: {
    serverComponentsExternalPackages: ["@node-rs/argon2", "mongoose", "pdfkit", "mammoth"],
    // pdfkit reads its standard-font metrics from disk at runtime.
    outputFileTracingIncludes: {
      "/api/v1/progress-reports/**": ["./node_modules/pdfkit/js/data/**"],
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
    ],
  },
  webpack: (config) => {
    config.resolve.alias.canvas = false;
    config.resolve.alias.encoding = false;
    return config;
  },
};

export default nextConfig;
