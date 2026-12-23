import { loadEnvConfig } from "@next/env";

// Load .env, .env.local etc. exactly as Next.js does before any module reads process.env.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
