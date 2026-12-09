import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { getAuthConfig } from "./auth/config.js";
import { createDatabaseConnection } from "./db/client.js";
import { getDatabaseConfig } from "./db/config.js";
import { createDatabaseReadinessCheck } from "./health/readiness.js";
import { createRetentionScheduler } from "./history/history.retention.js";
import { createPendingHistoryTracker } from "./history/history.tracker.js";
import {
  getAuthProxyClientIpConfig,
  getMockRateLimitConfig,
  getNodeEnv,
  getPort,
  getTrustProxyHops,
  resolveTrustProxySetting,
} from "./server-config.js";
import { createShutdownHandler } from "./shutdown.js";

// Validate startup configuration first so invalid env vars fail before creating any pool.
const nodeEnv = getNodeEnv();
const port = getPort();
const trustProxyHops = getTrustProxyHops();
const mockRateLimitConfig = getMockRateLimitConfig();
const authProxyClientIpConfig = getAuthProxyClientIpConfig();

// Auth configuration is validated first so a missing or malformed secret or
// base URL throws before creating the database pool.
const authConfig = getAuthConfig();

// One pool per process, shared by Drizzle and Better Auth. The URL, TLS policy,
// timeouts and pool size are validated here, before the pool exists, so a failed
// startup never leaves a pool behind.
const databaseConfig = getDatabaseConfig();
const database = createDatabaseConnection(databaseConfig.url, databaseConfig);

const historyTracker = createPendingHistoryTracker();

let app: ReturnType<typeof createApp>;
try {
  const auth = createAuth(database.db, authConfig);
  app = createApp({
    auth,
    db: database.db,
    historyTracker,
    trustProxy: resolveTrustProxySetting(trustProxyHops),
    mockRateLimit: mockRateLimitConfig,
    authProxyClientIp: authProxyClientIpConfig,
    readinessProbe: createDatabaseReadinessCheck(database.pool),
  });
} catch (error) {
  console.error(
    "Failed to initialize application dependencies:",
    error instanceof Error ? error.message : error,
  );

  try {
    await database.close();
  } catch (closeError) {
    console.error(
      "Failed to close the database pool after an initialization error:",
      closeError instanceof Error ? closeError.message : closeError,
    );
  }

  throw error;
}

// Express 5 calls the `listen` callback with the error on a failed bind, so the
// startup message is tied to the `listening` event instead.
const server = app.listen(port);

const retentionScheduler = createRetentionScheduler({
  db: database.db,
  enabled: nodeEnv !== "test",
});

server.once("listening", () => {
  console.log(`ShadowAPI API listening on http://localhost:${port}`);
  retentionScheduler.start();
});

function closeHttpServer(): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    // Idle keep-alive sockets would otherwise hold the process open until they
    // time out on their own.
    server.closeIdleConnections();
  });
}

const handleShutdown = createShutdownHandler({
  stopBackgroundJobs: () => retentionScheduler.stop(),
  closeHttpServer,
  drainPendingWork: () => historyTracker.drain(),
  closeDatabase: () => database.close(),
  // Only reached if the graceful shutdown deadline is exceeded, which means a
  // connection is stuck; without it the deployment host would SIGKILL later.
  forceExit: (exitCode) => process.exit(exitCode),
  log: (message) => console.log(message),
  logError: (message, error) => {
    console.error(message, error instanceof Error ? error.message : error);
  },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // The handler never rejects; the catch is a guard against future changes.
    void handleShutdown(signal).catch((error: unknown) => {
      console.error(
        "Shutdown failed:",
        error instanceof Error ? error.message : error,
      );
    });
  });
}

server.on("error", (error: NodeJS.ErrnoException) => {
  console.error(
    `Failed to start the HTTP server on port ${port}: ${error.message}`,
  );

  void (async () => {
    try {
      await retentionScheduler.stop();
    } catch (stopError) {
      console.error(
        "Failed to stop retention scheduler after startup error:",
        stopError instanceof Error ? stopError.message : stopError,
      );
    }

    try {
      await database.close();
    } catch (closeError) {
      console.error(
        "Failed to close the database pool after a startup error:",
        closeError instanceof Error ? closeError.message : closeError,
      );
    }

    // No process.exit(): with the pool closed and the server never listening,
    // nothing is left to keep the loop alive, so the process exits on its own.
    process.exitCode = 1;
  })();
});
