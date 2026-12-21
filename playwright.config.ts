import { existsSync } from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

import { getTestDatabaseUrl } from "./apps/api/src/db/config.ts";

// Load local .env without overriding explicit environment variables (e.g. CI).
const rootEnvPath = path.resolve(process.cwd(), ".env");
if (existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(rootEnvPath);
}

// Validate TEST_DATABASE_URL strictly before starting any server or migration.
// Never fall back to DATABASE_URL from .env.
const validatedTestDatabaseUrl = getTestDatabaseUrl(process.env);

const E2E_WEB_PORT = 3100;
const E2E_API_PORT = 3101;
const E2E_WEB_ORIGIN = `http://127.0.0.1:${E2E_WEB_PORT}`;
const E2E_API_ORIGIN = `http://127.0.0.1:${E2E_API_PORT}`;

function buildWebEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "NODE_ENV") {
      env[key] = value;
    }
  }
  env.API_BASE_URL = E2E_API_ORIGIN;
  return env;
}

const API_RUNTIME_ENV_ALLOWLIST = [
  "PATH",
  "HOME",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "TZ",
  "NODE_OPTIONS",
] as const;

function buildApiEnv(): Record<string, string> {
  const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
  if (!betterAuthSecret) {
    throw new Error("BETTER_AUTH_SECRET must be set before running E2E tests");
  }

  const env: Record<string, string> = {};
  for (const key of API_RUNTIME_ENV_ALLOWLIST) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }

  env.NODE_ENV = "test";
  env.PORT = String(E2E_API_PORT);
  env.DATABASE_URL = validatedTestDatabaseUrl;
  env.BETTER_AUTH_URL = E2E_WEB_ORIGIN;
  env.FRONTEND_URL = E2E_WEB_ORIGIN;
  env.BETTER_AUTH_SECRET = betterAuthSecret;
  return env;
}

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: process.env.CI ? "list" : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: E2E_WEB_ORIGIN,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: [
    {
      command:
        "npm run db:migrate --workspace=@shadowapi/api && node --import tsx apps/api/src/server.ts",
      url: `${E2E_API_ORIGIN}/ready`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: buildApiEnv(),
    },
    {
      command: `npm run dev --workspace=@shadowapi/web -- --webpack --port ${E2E_WEB_PORT} --hostname 127.0.0.1`,
      url: `${E2E_WEB_ORIGIN}/sign-in`,
      reuseExistingServer: false,
      timeout: 120_000,
      env: buildWebEnv(),
    },
  ],
});
