import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: {
    jsx: {
      runtime: "automatic",
    },
  },
  test: {
    maxWorkers: process.env.CI ? 2 : 4,
    testTimeout: 15_000,
  },
});
