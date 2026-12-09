import { applyDevelopmentDefault } from "./server-config.js";

// Local development only. An explicit NODE_ENV is never overridden.
applyDevelopmentDefault();

void import("./server.js").catch((error: unknown) => {
  console.error(
    "Failed to start the development server:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
