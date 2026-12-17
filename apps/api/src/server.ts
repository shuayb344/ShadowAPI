import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { getAuthConfig, getMcpServiceClientConfig } from "./auth/config.js";
import { provisionMcpServiceClient } from "./auth/service-client.js";
import { createDatabaseConnection } from "./db/client.js";
import { getDatabaseConfig } from "./db/config.js";
import { createDatabaseReadinessCheck } from "./health/readiness.js";
import { createRetentionScheduler } from "./history/history.retention.js";
import { createPendingHistoryTracker } from "./history/history.tracker.js";
import { applyHttpServerTimeouts } from "./http/server-timeouts.js";
import { createLogger, setDefaultLogger } from "./logging/logger.js";
import { toSafeErrorMessage, toSafeErrorName } from "./logging/redaction.js";
import {
  getAuthProxyClientIpConfig,
  getLogLevel,
  getManagementRateLimitConfig,
  getMockRateLimitConfig,
  getNodeEnv,
  getPort,
  getTokenExchangeRateLimitConfig,
  getTrustProxyHops,
  resolveTrustProxySetting,
} from "./server-config.js";
import { createShutdownHandler } from "./shutdown.js";

// Validate startup configuration first so invalid env vars fail before creating any pool.
const nodeEnv = getNodeEnv();
const logLevel = getLogLevel();

// One structured logger for the whole process. `LOG_LEVEL` sets the minimum
// level; error records go to stderr and every other level goes to stdout. The
// same instance becomes the default, so readiness, history, and mock logging
// share the configured level.
const logger = createLogger({ level: logLevel });
setDefaultLogger(logger);

const port = getPort();
const trustProxyHops = getTrustProxyHops();
const mockRateLimitConfig = getMockRateLimitConfig();
const managementRateLimitConfig = getManagementRateLimitConfig();
const tokenExchangeRateLimitConfig = getTokenExchangeRateLimitConfig();
const authProxyClientIpConfig = getAuthProxyClientIpConfig();

// Auth configuration is validated first so a missing or malformed secret or
// base URL throws before creating the database pool.
const authConfig = getAuthConfig();
const mcpServiceClientConfig = getMcpServiceClientConfig();

// One pool per process, shared by Drizzle and Better Auth. The URL, TLS policy,
// timeouts and pool size are validated here, before the pool exists, so a failed
// startup never leaves a pool behind.
const databaseConfig = getDatabaseConfig();
const database = createDatabaseConnection(databaseConfig.url, databaseConfig);

const historyTracker = createPendingHistoryTracker();

let app: ReturnType<typeof createApp>;
try {
  const auth = createAuth(database.db, authConfig, {
    mcpServiceClientId: mcpServiceClientConfig?.clientId,
    tokenExchangeRateLimit: {
      client: tokenExchangeRateLimitConfig.client,
      user: tokenExchangeRateLimitConfig.user,
    },
  });
  if (mcpServiceClientConfig) {
    await provisionMcpServiceClient({
      auth,
      db: database.db,
      config: mcpServiceClientConfig,
      apiResourceUrl: authConfig.oauth!.apiResourceUrl,
      mcpResourceUrl: authConfig.oauth!.mcpResourceUrl,
    });
  }
  app = createApp({
    auth,
    authConfig,
    db: database.db,
    historyTracker,
    trustProxy: resolveTrustProxySetting(trustProxyHops),
    mockRateLimit: mockRateLimitConfig,
    managementRateLimit: managementRateLimitConfig,
    oauthTokenRateLimit: tokenExchangeRateLimitConfig.tokenEndpoint,
    authProxyClientIp: authProxyClientIpConfig,
    readinessProbe: createDatabaseReadinessCheck(database.pool),
  });
} catch (error) {
  logger.error("application_init_failed", {
    errorName: toSafeErrorName(error),
    message: toSafeErrorMessage(error),
  });

  try {
    await database.close();
  } catch (closeError) {
    logger.error("database_pool_close_failed", {
      phase: "application_init",
      errorName: toSafeErrorName(closeError),
      message: toSafeErrorMessage(closeError),
    });
  }

  throw error;
}

// Express 5 calls the `listen` callback with the error on a failed bind, so the
// startup message is tied to the `listening` event instead.
const server = app.listen(port);

// Explicit ingress receive timeouts: a slow or incomplete upload cannot hold a
// connection open indefinitely. These bound request receipt only; mock delay
// timers run after the request is received and are unaffected.
const httpTimeouts = applyHttpServerTimeouts(server);

const retentionScheduler = createRetentionScheduler({
  db: database.db,
  enabled: nodeEnv !== "test",
});

server.once("listening", () => {
  // The server binds the configured port on the host default interface, which
  // is not necessarily localhost (Render forwards external traffic to it).
  // Log the port and the mode, and make no claim about localhost.
  logger.info("server_listening", {
    port,
    nodeEnv,
    message: "HTTP server bound to the configured PORT",
    headersTimeoutMs: httpTimeouts.headersTimeoutMs,
    requestTimeoutMs: httpTimeouts.requestTimeoutMs,
    keepAliveTimeoutMs: httpTimeouts.keepAliveTimeoutMs,
  });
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
  log: (message) => logger.info("shutdown_progress", { message }),
  logError: (message, error) => {
    logger.error("shutdown_step_failed", {
      step: message,
      errorName: toSafeErrorName(error),
      message: toSafeErrorMessage(error),
    });
  },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // The handler never rejects; the catch is a guard against future changes.
    void handleShutdown(signal).catch((error: unknown) => {
      logger.error("shutdown_failed", {
        signal,
        errorName: toSafeErrorName(error),
        message: toSafeErrorMessage(error),
      });
    });
  });
}

server.on("error", (error: NodeJS.ErrnoException) => {
  logger.error("server_bind_failed", {
    port,
    errorName: toSafeErrorName(error),
    message: toSafeErrorMessage(error),
  });

  void (async () => {
    try {
      await retentionScheduler.stop();
    } catch (stopError) {
      logger.error("retention_scheduler_stop_failed", {
        errorName: toSafeErrorName(stopError),
        message: toSafeErrorMessage(stopError),
      });
    }

    try {
      await database.close();
    } catch (closeError) {
      logger.error("database_pool_close_failed", {
        phase: "server_start",
        errorName: toSafeErrorName(closeError),
        message: toSafeErrorMessage(closeError),
      });
    }

    // No process.exit(): with the pool closed and the server never listening,
    // nothing is left to keep the loop alive, so the process exits on its own.
    process.exitCode = 1;
  })();
});
