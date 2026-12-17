import { getMcpConfig, type LogLevel } from "./config.js";
import {
  MCP_SERVICE_NAME,
  shutdownMcpServer,
  startMcpServer,
} from "./server.js";

export { MCP_SERVICE_NAME };

const LOG_LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function writeLog(
  minLevel: LogLevel,
  level: LogLevel,
  event: string,
  fields?: Record<string, unknown>,
): void {
  if (LOG_LEVEL_RANK[level] < LOG_LEVEL_RANK[minLevel]) {
    return;
  }
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    service: MCP_SERVICE_NAME,
    event,
    ...fields,
  });
  if (level === "error") {
    console.error(line);
  } else {
    console.log(line);
  }
}

function toSafeErrorFields(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return {
      errorName: error.name,
      message: error.message,
    };
  }
  return {
    errorName: "UnknownError",
    message: "Unexpected startup error",
  };
}

async function main(): Promise<void> {
  let logLevel: LogLevel = "info";

  try {
    const config = getMcpConfig();
    logLevel = config.logLevel;

    const server = await startMcpServer(config);
    const address = server.address();
    const listeningPort =
      address !== null && typeof address === "object"
        ? address.port
        : config.port;

    writeLog(logLevel, "info", "mcp_server_listening", {
      port: listeningPort,
    });

    const handleSignal = (signal: NodeJS.Signals) => {
      writeLog(logLevel, "info", "mcp_server_shutdown_started", { signal });
      void shutdownMcpServer(server)
        .then(() => {
          writeLog(logLevel, "info", "mcp_server_stopped", { signal });
          process.exit(0);
        })
        .catch((error: unknown) => {
          writeLog(logLevel, "error", "mcp_server_shutdown_failed", {
            signal,
            ...toSafeErrorFields(error),
          });
          process.exit(1);
        });
    };

    process.once("SIGINT", handleSignal);
    process.once("SIGTERM", handleSignal);
  } catch (error) {
    writeLog(logLevel, "error", "mcp_server_start_failed", {
      ...toSafeErrorFields(error),
    });
    process.exit(1);
  }
}

void main();
