import http, { type Server } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  InvalidTokenError,
  ServerError,
} from "@modelcontextprotocol/sdk/server/auth/errors.js";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import type { OAuthTokenVerifier } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import { getOAuthProtectedResourceMetadataUrl } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, {
  type Express,
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from "express";
import { ShadowApiClient } from "./api/client.js";
import {
  createProtectedResourceMetadataRouter,
} from "./auth/metadata.js";
import {
  createMcpTokenVerifier,
  McpInvalidTokenError,
  McpJwksUnavailableError,
} from "./auth/verifier.js";
import type { McpConfig } from "./config.js";
import { registerAllShadowApiTools, type ToolRuntimeDeps } from "./tools/index.js";

export const MCP_SERVICE_NAME = "shadowapi-mcp";
export const MCP_ENDPOINT_PATH = "/mcp";
export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
const IDLE_SWEEP_INTERVAL_MS = 25;
const FORCE_CLOSE_FALLBACK_MS = 250;

export interface CreateMcpAppOptions {
  /** Optional verifier override (defaults to `createMcpTokenVerifier(config)`). */
  verifier?: OAuthTokenVerifier;
  /** Optional `McpServer` factory override for testing transport/auth propagation. */
  createMcpServer?: () => McpServer;
}

export interface StartMcpServerOptions extends CreateMcpAppOptions {
  host?: string;
}

export interface ShutdownMcpServerOptions {
  timeoutMs?: number;
}

const activeShutdowns = new WeakMap<Server, Promise<void>>();

function createDefaultMcpServer(deps: ToolRuntimeDeps): McpServer {
  const server = new McpServer({
    name: MCP_SERVICE_NAME,
    version: "0.0.0",
  });
  registerAllShadowApiTools(server, deps);
  return server;
}

function createMcpBearerAuthMiddleware(
  config: McpConfig,
  baseVerifier: OAuthTokenVerifier,
): RequestHandler {
  const resourceMetadataUrl = getOAuthProtectedResourceMetadataUrl(
    new URL(config.mcpResourceUrl),
  );
  const expectedResource = new URL(config.mcpResourceUrl);

  return (req: Request, res: Response, next: NextFunction): void => {
    let jwksUnavailable = false;
    const originalStatus = res.status.bind(res);

    res.status = ((code: number) =>
      originalStatus(jwksUnavailable && code === 500 ? 503 : code)) as Response["status"];

    const requestVerifier: OAuthTokenVerifier = {
      async verifyAccessToken(token: string) {
        try {
          return await baseVerifier.verifyAccessToken(token);
        } catch (error) {
          if (error instanceof McpInvalidTokenError) {
            throw new InvalidTokenError(error.message);
          }
          if (error instanceof McpJwksUnavailableError) {
            jwksUnavailable = true;
            throw new ServerError(error.message);
          }
          throw new ServerError("Internal Server Error");
        }
      },
    };

    const sdkMiddleware = requireBearerAuth({
      verifier: requestVerifier,
      resourceMetadataUrl,
      expectedResource,
    });

    void sdkMiddleware(req, res, (err?: unknown) => {
      res.status = originalStatus;
      next(err);
    });
  };
}

/**
 * Builds the Express application for the ShadowAPI MCP service without
 * binding to a network port or reading `process.env`.
 */
export function createMcpApp(
  config: McpConfig,
  options: CreateMcpAppOptions = {},
): Express {
  const app = express();
  app.disable("x-powered-by");

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: MCP_SERVICE_NAME,
    });
  });

  app.use(createProtectedResourceMetadataRouter(config));

  const verifier = options.verifier ?? createMcpTokenVerifier(config);
  const apiClient = new ShadowApiClient(config);
  const defaultToolDeps: ToolRuntimeDeps = { config, apiClient };
  const createServer =
    options.createMcpServer ?? (() => createDefaultMcpServer(defaultToolDeps));
  const authMiddleware = createMcpBearerAuthMiddleware(config, verifier);

  app.all(
    MCP_ENDPOINT_PATH,
    authMiddleware,
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const mcpServer = createServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      let cleanedUp = false;
      const cleanup = async () => {
        if (cleanedUp) {
          return;
        }
        cleanedUp = true;
        await Promise.allSettled([transport.close(), mcpServer.close()]);
      };

      res.once("close", () => {
        void cleanup();
      });

      try {
        await mcpServer.connect(transport);
        await transport.handleRequest(req, res);
      } catch (error) {
        await cleanup();
        if (!res.headersSent) {
          next(error);
        }
      }
    },
  );

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: "not_found",
    });
  });

  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      if (res.headersSent) {
        next(err);
        return;
      }
      res.status(500).json({
        error: "internal_server_error",
      });
    },
  );

  return app;
}

/**
 * Creates the Express app and starts listening on `config.port`.
 * Resolves only after the server is actively listening; rejects on bind error.
 */
export async function startMcpServer(
  config: McpConfig,
  options: StartMcpServerOptions = {},
): Promise<Server> {
  const app = createMcpApp(config, options);
  const server = http.createServer(app);

  return new Promise<Server>((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };

    const onListening = () => {
      server.off("error", onError);
      resolve(server);
    };

    server.once("error", onError);
    server.once("listening", onListening);

    if (options.host !== undefined) {
      server.listen(config.port, options.host);
    } else {
      server.listen(config.port);
    }
  });
}

/**
 * Gracefully stops accepting new connections, waits for in-flight requests up
 * to `timeoutMs`, and forcefully closes remaining connections if the deadline
 * expires. Idempotent across repeated calls and safe on already-closed servers.
 */
export function shutdownMcpServer(
  server: Server,
  options: ShutdownMcpServerOptions = {},
): Promise<void> {
  const existing = activeShutdowns.get(server);
  if (existing) {
    return existing;
  }

  if (!server.listening) {
    const resolved = Promise.resolve();
    activeShutdowns.set(server, resolved);
    return resolved;
  }

  const timeoutMs = Math.max(0, options.timeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS);

  const shutdownPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    let deadlineTimer: NodeJS.Timeout | undefined;
    let idleSweepTimer: NodeJS.Timeout | undefined;
    let fallbackTimer: NodeJS.Timeout | undefined;

    const clearTimers = () => {
      if (deadlineTimer !== undefined) {
        clearTimeout(deadlineTimer);
        deadlineTimer = undefined;
      }
      if (idleSweepTimer !== undefined) {
        clearInterval(idleSweepTimer);
        idleSweepTimer = undefined;
      }
      if (fallbackTimer !== undefined) {
        clearTimeout(fallbackTimer);
        fallbackTimer = undefined;
      }
    };

    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimers();
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };

    deadlineTimer = setTimeout(() => {
      if (idleSweepTimer !== undefined) {
        clearInterval(idleSweepTimer);
        idleSweepTimer = undefined;
      }
      server.closeAllConnections();
      // Wait for server.close's callback to confirm actual closure, bounded
      // by a short fallback so shutdown can never hang indefinitely.
      fallbackTimer = setTimeout(() => {
        finish();
      }, FORCE_CLOSE_FALLBACK_MS);
    }, timeoutMs);

    server.close((error) => {
      if (
        error &&
        (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING"
      ) {
        finish(error);
        return;
      }
      finish();
    });

    server.closeIdleConnections();
    idleSweepTimer = setInterval(() => {
      server.closeIdleConnections();
    }, IDLE_SWEEP_INTERVAL_MS);
  });

  activeShutdowns.set(server, shutdownPromise);
  return shutdownPromise;
}
