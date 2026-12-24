import { defineConfig } from "vitest/config";

// In CI, PostgreSQL integration suites must never skip silently because
// TEST_DATABASE_URL is missing. Fail fast before running any test file.
if (process.env.CI === "true" && !process.env.TEST_DATABASE_URL?.trim()) {
  throw new Error(
    "TEST_DATABASE_URL must be set when CI=true so database integration suites do not skip.",
  );
}

export default defineConfig({
  test: {
    fileParallelism: false,
  },
});
