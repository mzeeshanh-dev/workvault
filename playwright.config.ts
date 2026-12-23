import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests drive a real production build (`next start`) against a real local MongoDB
 * database (`workvault_e2e`). Groq and Cloudinary are replaced by tests/e2e/mock-services.mjs,
 * so these are E2E tests with MOCKED external providers.
 */
const APP_PORT = 3100;
const MOCK_PORT = 3199;
const MOCK = `https://localhost:${MOCK_PORT}`;

const appEnv = {
  NODE_ENV: "production",
  PORT: String(APP_PORT),
  MONGODB_URI: process.env.E2E_MONGODB_URI || "mongodb://127.0.0.1:27017/workvault_e2e",
  NEXT_PUBLIC_APP_URL: `http://localhost:${APP_PORT}`,
  ACCESS_TOKEN_SECRET: "e2e_access_token_secret_long_enough_for_production_checks",
  REFRESH_TOKEN_PEPPER: "e2e_refresh_pepper_long_enough_for_production_checks_1",
  APP_ENCRYPTION_KEY: "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0",
  GROQ_API_BASE_URL: `${MOCK}/openai/v1`,
  CLOUDINARY_CLOUD_NAME: "e2e-cloud",
  CLOUDINARY_API_KEY: "111111111111111",
  CLOUDINARY_API_SECRET: "e2e_cloudinary_secret",
  CLOUDINARY_API_BASE_URL: MOCK,
  // E2E only: trust the mock's self-signed certificate.
  NODE_TLS_REJECT_UNAUTHORIZED: "0",
};

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "retain-on-failure",
    // The browser uploads directly to the HTTPS mock (self-signed certificate).
    ignoreHTTPSErrors: true,
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node tests/e2e/mock-services.mjs",
      url: `${MOCK}/health`,
      ignoreHTTPSErrors: true,
      env: { MOCK_PORT: String(MOCK_PORT), CLOUDINARY_API_SECRET: appEnv.CLOUDINARY_API_SECRET },
      reuseExistingServer: false,
    },
    {
      command: `npx next start -p ${APP_PORT}`,
      url: `http://localhost:${APP_PORT}/login`,
      env: appEnv,
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
