import { getMcpConfig } from "./config.js";
import { createLogger, type Logger } from "./logging/logger.js";
import { toSafeErrorMessage, toSafeErrorName } from "./logging/redaction.js";
import {
  MCP_SERVICE_NAME,
  shutdownMcpServer,
  startMcpServer,
} from "./server.js";

export { MCP_SERVICE_NAME };

async function main(): Promise<void> {
  let logger: Logger = createLogger({ level: "info" });

  try {
    const config = getMcpConfig();
    logger = createLogger({ level: config.logLevel });

    const server = await startMcpServer(config, { logger });
    const address = server.address();
    const listeningPort =
      address !== null && typeof address === "object"
        ? address.port
        : config.port;

    logger.info("mcp_server_listening", {
      port: listeningPort,
      headersTimeoutMs: server.headersTimeout,
      requestTimeoutMs: server.requestTimeout,
      keepAliveTimeoutMs: server.keepAliveTimeout,
    });

    const handleSignal = (signal: NodeJS.Signals) => {
      logger.info("mcp_server_shutdown_started", { signal });
      void shutdownMcpServer(server)
        .then(() => {
          logger.info("mcp_server_stopped", { signal });
          process.exit(0);
        })
        .catch((error: unknown) => {
          logger.error("mcp_server_shutdown_failed", {
            signal,
            errorName: toSafeErrorName(error),
            message: toSafeErrorMessage(error),
          });
          process.exit(1);
        });
    };

    process.once("SIGINT", handleSignal);
    process.once("SIGTERM", handleSignal);
  } catch (error) {
    logger.error("mcp_server_start_failed", {
      errorName: toSafeErrorName(error),
      message: toSafeErrorMessage(error),
    });
    process.exit(1);
  }
}

void main();
