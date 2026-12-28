import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // Integration tests share one local MongoDB server; run files one at a time.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      // Fixed test secrets (never real credentials).
      ACCESS_TOKEN_SECRET: "test_access_token_secret_that_is_long_enough_123",
      REFRESH_TOKEN_PEPPER: "test_refresh_pepper_that_is_long_enough_123456",
      APP_ENCRYPTION_KEY: "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90",
      APP_ENCRYPTION_KEY_ID: "test-v1",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      GROQ_API_BASE_URL: "https://groq.invalid/openai/v1",
      GROQ_DEFAULT_MODEL: "llama-3.3-70b-versatile",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      // `server-only` throws outside a React Server environment; tests run in plain Node.
      "server-only": path.resolve(__dirname, "./tests/helpers/server-only-stub.ts"),
    },
  },
});
