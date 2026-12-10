import { getDefaultLogger } from "./logging/logger.js";
import { toSafeErrorMessage, toSafeErrorName } from "./logging/redaction.js";
import { applyDevelopmentDefault } from "./server-config.js";

// Local development only. An explicit NODE_ENV is never overridden.
applyDevelopmentDefault();

void import("./server.js").catch((error: unknown) => {
  getDefaultLogger().error("development_server_start_failed", {
    errorName: toSafeErrorName(error),
    message: toSafeErrorMessage(error),
  });
  process.exitCode = 1;
});
