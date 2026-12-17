import express, { type Express, type NextFunction, type Request, type Response } from "express";
import { toNodeHandler } from "better-auth/node";

import type { Auth } from "./auth/auth.js";
import type { AuthConfig } from "./auth/config.js";
import { requireAuth } from "./auth/middleware.js";
import {
  createAuthRateLimiter,
  type AuthRateLimitOptions,
} from "./auth/auth-rate-limit.middleware.js";
import {
  createAuthClientIpMiddleware,
  sanitizeVerifiedClientIpHeader,
  type AuthClientIpMiddlewareOptions,
} from "./auth/client-ip-middleware.js";
import { createOAuthTokenBodyLimitMiddleware } from "./auth/oauth-token-body-limit.middleware.js";
import {
  createOAuthTokenRateLimiter,
  type OAuthTokenRateLimitOptions,
} from "./auth/oauth-token-rate-limit.middleware.js";
import { createAccountRouter } from "./account/account.router.js";
import { createApiKeysRouter } from "./api-keys/api-keys.router.js";
import { createCorsRouter } from "./cors/cors.router.js";
import type { Database } from "./db/client.js";
import {
  describeDatabaseError,
  isDatabaseUnavailableError,
  isStatementTimeoutError,
} from "./db/errors.js";
import { createEndpointsRouter } from "./endpoints/endpoints.router.js";
import type { ReadinessProbe } from "./health/readiness.js";
import { createHistoryRouter } from "./history/history.router.js";
import type { PendingHistoryTracker } from "./history/history.tracker.js";
import { getDefaultLogger, type Logger } from "./logging/logger.js";
import {
  toSafeErrorMessage,
  toSafeErrorName,
  toSafeErrorStack,
} from "./logging/redaction.js";
import {
  createRequestIdMiddleware,
  getRequestId,
} from "./logging/request-id.middleware.js";
import {
  createRequestLogMiddleware,
  type RequestLogOptions,
} from "./logging/request-log.middleware.js";
import { DEFAULT_RESOURCE_LIMITS, type ResourceLimits } from "./limits/resource-limits.js";
import { createMockContentTypeMiddleware } from "./mock/mock-content-type.middleware.js";
import { createMockRouter } from "./mock/mock.router.js";
import type { MockDispatchHandler } from "./mock/mock.types.js";
import { createManagementRateLimiter } from "./rate-limit/management-rate-limit.middleware.js";
import { createProjectsRouter } from "./projects/projects.router.js";
import { createMockRateLimiter } from "./rate-limit/rate-limit.middleware.js";
import type { RateLimitOptions } from "./rate-limit/rate-limit.types.js";
import { createRoutesRouter } from "./routes/routes.router.js";
import { createScenariosRouter } from "./scenarios/scenarios.router.js";
import {
  resolveTrustProxySetting,
  type TrustProxySetting,
} from "./server-config.js";

export interface AppOptions {
  auth: Auth;
  /** Optional auth configuration used to derive delegated JWT issuer/audience. */
  authConfig?: Pick<AuthConfig, "baseUrl" | "oauth">;
  /** Optional explicit override for delegated JWT issuer and audience. */
  delegatedAuth?: {
    issuer: string;
    audience: string;
  };
  db?: Database;
  generateEndpointPublicId?: () => string;
  mockDispatchHandler?: MockDispatchHandler;
  historyTracker?: PendingHistoryTracker;
  /**
   * Express `trust proxy` configuration (`false` or validated hop count `0..10`).
   * Defaults to `false` so spoofed forwarding headers are ignored by default.
   */
  trustProxy?: TrustProxySetting;
  /** Optional configuration overrides for the public `/mock` rate limiter. */
  mockRateLimit?: RateLimitOptions;
  /**
   * Optional configuration overrides for the authenticated per-user management
   * rate limiter. Defaults to 600 requests per 60-second fixed window per user.
   */
  managementRateLimit?: RateLimitOptions;
  /** Creation caps; defaults to the approved production values. */
  resourceLimits?: ResourceLimits;
  /** Configuration for proxy client-IP verification on `/api/auth/*`. */
  authProxyClientIp?: AuthClientIpMiddlewareOptions;
  /** Optional configuration overrides for `/api/auth/*` rate limiting. */
  authRateLimit?: AuthRateLimitOptions;
  /** Optional configuration overrides for `POST /api/auth/oauth2/token` Layer A rate limiting. */
  oauthTokenRateLimit?: OAuthTokenRateLimitOptions;
  /** Optional override for `POST /api/auth/oauth2/token` max body bytes (default 16 KiB). */
  oauthTokenMaxBodyBytes?: number;
  /**
   * Database readiness probe used by `GET /ready`. It resolves when the
   * database answers and rejects otherwise. When it is omitted (for example in
   * unit tests), `/ready` answers 503.
   */
  readinessProbe?: ReadinessProbe;
  /**
   * Logger for request errors and completion records. Defaults to the
   * process-wide logger configured from `LOG_LEVEL`.
   */
  logger?: Logger;
  /** Optional overrides for the request completion middleware. */
  requestLog?: RequestLogOptions;
}

/**
 * Creates the Express application with all routes registered.
 *
 * Better Auth is mounted on `/api/auth/*splat` ahead of any body-parsing
 * middleware, preserving the incoming request stream. The application is
 * exported as a factory accepting its dependencies so tests can exercise HTTP
 * handling without binding a port or creating live database connections.
 */
export function createApp(options: AppOptions): Express {
  const app = express();
  const logger = options.logger ?? getDefaultLogger();

  // 1. Request correlation: the ID is assigned and the response header is set
  // before any other middleware, so every route, error response, and log record
  // carries it. Completion logging is mounted next and reads the same ID.
  app.use(createRequestIdMiddleware());
  app.use(createRequestLogMiddleware({ logger, ...options.requestLog }));

  // 2. Trusted proxy setting (defaults to false; validated numeric hops convert cleanly)
  const trustProxySetting =
    options.trustProxy === undefined || options.trustProxy === false
      ? false
      : resolveTrustProxySetting(options.trustProxy);
  app.set("trust proxy", trustProxySetting);

  // 3. Strip any client-supplied verified-IP header ahead of all routes.
  app.use(sanitizeVerifiedClientIpHeader);

  // 4. Better Auth handler must be mounted before any body-parsing middleware
  // so the raw request stream is not consumed beforehand.
  // Root OAuth 2.1 Authorization Server Metadata (RFC 8414) delegates
  // directly to Better Auth's `handleIssuerMetadataRequest` without
  // duplicating or manually constructing metadata.
  const authClientIpMiddleware = createAuthClientIpMiddleware(
    options.authProxyClientIp,
  );
  const authRateLimiter = createAuthRateLimiter(options.authRateLimit);
  const oauthTokenRateLimiter = createOAuthTokenRateLimiter(
    options.oauthTokenRateLimit,
  );
  const oauthTokenBodyLimit = createOAuthTokenBodyLimitMiddleware(
    options.oauthTokenMaxBodyBytes,
  );
  const authNodeHandler = toNodeHandler(options.auth);

  app.all(
    "/.well-known/oauth-authorization-server",
    authClientIpMiddleware,
    authRateLimiter,
    authNodeHandler,
  );

  app.post(
    "/api/auth/oauth2/token",
    authClientIpMiddleware,
    oauthTokenRateLimiter,
    oauthTokenBodyLimit,
    authNodeHandler,
  );

  app.all(
    "/api/auth/*splat",
    authClientIpMiddleware,
    authRateLimiter,
    authNodeHandler,
  );

  // 5. Liveness and readiness probes (always exempt from /mock rate limiting)
  app.get("/health", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(200).json({ status: "ok", service: "shadowapi-api" });
  });

  app.get("/ready", async (_req, res) => {
    res.set("Cache-Control", "no-store");

    if (!options.readinessProbe) {
      res.status(503).json({ status: "not_ready" });
      return;
    }

    try {
      await options.readinessProbe();
      res.status(200).json({ status: "ready" });
    } catch {
      // The probe logs sanitized state transitions; the response stays generic.
      res.status(503).json({ status: "not_ready" });
    }
  });

  // 6. Management routes
  // One authenticated per-user limiter is shared by every management router.
  // Each router mounts it after `requireAuth`, so unauthenticated requests never
  // consume a bucket and identity is never taken from a header or body.
  const managementRateLimiter = options.db
    ? createManagementRateLimiter(options.managementRateLimit)
    : null;
  const authBaseUrl = (
    options.auth as { options?: { baseURL?: string } }
  ).options?.baseURL;
  const delegatedIssuer =
    options.delegatedAuth?.issuer ??
    options.authConfig?.baseUrl ??
    authBaseUrl;
  const delegatedAudience =
    options.delegatedAuth?.audience ??
    options.authConfig?.oauth?.apiResourceUrl ??
    delegatedIssuer;
  const authMiddleware = options.db
    ? requireAuth(options.auth, {
        db: options.db,
        issuer: delegatedIssuer,
        audience: delegatedAudience,
      })
    : undefined;
  const managementOptions = {
    authMiddleware,
    rateLimit: managementRateLimiter ?? undefined,
    limits: options.resourceLimits ?? DEFAULT_RESOURCE_LIMITS,
  };

  // Scenario endpoints support up to 1 MiB decoded UTF-8 response bodies.
  // In the worst case where a 1 MiB response body consists of escaped control
  // characters (e.g. \u0001 requiring 6 ASCII bytes per character in JSON), the
  // raw JSON string requires ~6.0 MiB, plus scenario metadata, headers, and conditions.
  // The router authenticates first, then applies its own bounded 8 MiB parser, so
  // an unauthenticated request is answered 401 without parsing its body. Mounting
  // it ahead of the general 1 MiB `/api` parser keeps other endpoints at 1 MiB.
  if (options.db) {
    app.use(
      "/api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios",
      createScenariosRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
  }

  // Scoped JSON body parsing for remaining /api management routes (1 MiB limit),
  // keeping /mock independent so `/mock` can apply rate limiting before parsing
  // and preserve `strict: false` for JSON primitives.
  app.use("/api", express.json({ limit: "1mb" }));

  if (options.db) {
    app.use(
      "/api/account",
      createAccountRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
    app.use(
      "/api/projects/:projectId/endpoints/:endpointId/api-keys",
      createApiKeysRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
    app.use(
      "/api/projects/:projectId/endpoints/:endpointId/cors",
      createCorsRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
    app.use(
      "/api/projects/:projectId/endpoints/:endpointId/history",
      createHistoryRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
    app.use(
      "/api/projects/:projectId/endpoints/:endpointId/routes",
      createRoutesRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
    app.use(
      "/api/projects/:projectId/endpoints",
      createEndpointsRouter({
        db: options.db,
        auth: options.auth,
        generatePublicId: options.generateEndpointPublicId,
        ...managementOptions,
      }),
    );
    app.use(
      "/api/projects",
      createProjectsRouter({ db: options.db, auth: options.auth, ...managementOptions }),
    );
  }

  // Catch-all 404 fallback for unmatched /api/* routes (returns JSON instead of Express HTML)
  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({
      error: "Not Found",
      message: "Route not found",
    });
  });

  // 7–10. Public mock serving: /mock rate limiter -> content-type guard ->
  // /mock JSON parser -> mock router. The guard rejects a non-empty body with
  // an unsupported media type before the router can consume quota or register
  // history listeners. Supported JSON bodies are left untouched for the parser.
  if (options.db) {
    const mockRateLimiter = createMockRateLimiter(options.mockRateLimit);
    app.use(
      "/mock",
      mockRateLimiter,
      createMockContentTypeMiddleware(),
      express.json({
        limit: "1mb",
        strict: false,
        type: ["application/json", "application/*+json"],
      }),
      createMockRouter({
        db: options.db,
        dispatchHandler: options.mockDispatchHandler,
        historyTracker: options.historyTracker,
      }),
    );
  }

  // Safe error handler: catch malformed JSON, keep responses generic, and log
  // one redacted structured record. No stack trace or internal detail is ever
  // returned to the client.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      "status" in err &&
      err.status === 400 &&
      "body" in err
    ) {
      res.status(400).json({
        error: "Bad Request",
        message: "Invalid JSON payload",
      });
      return;
    }

    if (
      typeof err === "object" &&
      err !== null &&
      "type" in err &&
      (err as { type?: unknown }).type === "entity.too.large"
    ) {
      res.status(413).json({
        error: "Payload Too Large",
        message: "Request payload exceeds size limit",
      });
      return;
    }

    if (
      typeof err === "object" &&
      err !== null &&
      "type" in err &&
      (err as { type?: unknown }).type === "request.aborted"
    ) {
      return;
    }

    // A statement cancelled by `statement_timeout` is reported as a gateway
    // timeout: the server was reachable but did not finish in time.
    if (isStatementTimeoutError(err)) {
      logger.error("request_timed_out", {
        requestId: getRequestId(req),
        databaseError: describeDatabaseError(err),
      });
      res.status(504).json({
        error: "Gateway Timeout",
        message: "The request timed out",
      });
      return;
    }

    // A database that is unreachable, restarting, out of connection slots, or
    // whose socket was lost is temporary infrastructure trouble: answer 503 with
    // a generic body. Constraint violations, invalid SQL, and programming errors
    // fall through to the generic 500 below.
    if (isDatabaseUnavailableError(err)) {
      // Code only: the driver message embeds the host, port, and sometimes the
      // failing statement, so it must not reach the log.
      logger.error("database_unavailable", {
        requestId: getRequestId(req),
        databaseError: describeDatabaseError(err),
      });
      res.status(503).json({
        error: "Service Unavailable",
        message: "Database temporarily unavailable",
      });
      return;
    }

    // The stack is written server-side only and passes through redaction first.
    logger.error("request_failed", {
      requestId: getRequestId(req),
      errorName: toSafeErrorName(err),
      message: toSafeErrorMessage(err),
      stack: toSafeErrorStack(err),
    });
    res.status(500).json({
      error: "Internal Server Error",
      message: "An unexpected error occurred",
    });
  });

  return app;
}
