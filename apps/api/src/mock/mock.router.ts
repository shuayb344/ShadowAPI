import { Router, type Request, type Response, type NextFunction } from "express";
import { and, eq, inArray, sql } from "drizzle-orm";

import { endpoints, endpointCors, routes, scenarios, scenarioConditions } from "../db/app-schema.js";
import type { Database } from "../db/client.js";
import {
  extractMockApiKeyCredentials,
  hashApiKey,
} from "../api-keys/api-keys.utils.js";
import {
  appendVaryOrigin,
  matchCorsOrigin,
  mergeVaryHeaders,
  parseAndValidateAccessControlRequestHeaders,
} from "../cors/cors.utils.js";
import type { CorsMatchResult } from "../cors/cors.types.js";
import { recordMockRequestHistory } from "../history/history.service.js";
import type { PendingHistoryTracker } from "../history/history.tracker.js";
import { getDefaultLogger } from "../logging/logger.js";
import { toSafeErrorMessage } from "../logging/redaction.js";
import { getRequestId } from "../logging/request-id.middleware.js";
import { admitProjectRequest } from "../quota/quota.service.js";
import { normalizeRoutePath, RoutePathError } from "../routes/routes.utils.js";
import { isProhibitedResponseHeader } from "../scenarios/response-headers.js";
import {
  selectMatchingScenario,
  type EvaluatableScenario,
  type MockRequestData,
  type ScenarioConditionRecord,
} from "./mock.evaluator.js";
import type {
  MockDefaultScenarioContext,
  MockDispatchHandler,
  MockMatchType,
  MockResolutionContext,
  MockResolvedRequest,
  MockScenarioContext,
} from "./mock.types.js";
import type {
  ConditionOperator,
  ConditionSource,
  ScenarioFailureType,
} from "../scenarios/scenarios.schema.js";

export const DEFAULT_SIMULATED_TIMEOUT_MS = 5_000;

export interface MockRouterOptions {
  db: Database;
  dispatchHandler?: MockDispatchHandler;
  simulatedTimeoutMs?: number;
  defaultQuotaLimit?: number;
  historyTracker?: PendingHistoryTracker;
}

const ALLOWED_METHODS_ORDER = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

const BODYLESS_STATUS_CODES = new Set([204, 205, 304]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_REGEX = /[\x00-\x1f\x7f]/;
const MALFORMED_PERCENT_REGEX = /%(?![0-9a-fA-F]{2})/;

interface ParsedMockUrl {
  publicId: string;
  rawRemainingPath: string;
}

interface MockAuthEvaluationRow extends Record<string, unknown> {
  hasKeys: boolean;
  id: string | null;
  keyHash: string | null;
  revokedAt: Date | string | null;
  isExpired: boolean | null;
}

/**
 * Extracts the endpoint public ID and the raw remaining path from an incoming mock request.
 *
 * Requirements:
 * - Operates on mount-relative URL (req.url inside the '/mock' router mount).
 * - Excludes the query string from route identity.
 * - Does not treat encoded slashes (%2F) as path delimiters.
 * - Detects and rejects malformed percent-encoding and control characters.
 * - Does not silently resolve dot segments before validation.
 */
function parseMockRequestUrl(mountRelativeUrl: string): ParsedMockUrl {
  // 1. Strip query string
  const queryIndex = mountRelativeUrl.indexOf("?");
  const pathWithoutQuery =
    queryIndex !== -1 ? mountRelativeUrl.slice(0, queryIndex) : mountRelativeUrl;

  // 2. Reject raw literal control characters (ASCII 0x00–0x1F, 0x7F)
  if (CONTROL_CHARACTERS_REGEX.test(pathWithoutQuery)) {
    throw new RoutePathError("Route path contains control characters");
  }

  // 3. Mount-relative URL must begin with '/'
  if (!pathWithoutQuery.startsWith("/")) {
    throw new RoutePathError("Route path must begin with '/'");
  }

  // Strip leading '/' to access '<publicId>/<remainingPath>'
  const stripped = pathWithoutQuery.slice(1);
  if (stripped.length === 0) {
    return { publicId: "", rawRemainingPath: "/" };
  }

  // 4. Extract publicId before the first literal '/'
  const slashIndex = stripped.indexOf("/");
  let rawPublicId: string;
  let rawRemainingPath: string;

  if (slashIndex === -1) {
    rawPublicId = stripped;
    rawRemainingPath = "/";
  } else {
    rawPublicId = stripped.slice(0, slashIndex);
    rawRemainingPath = stripped.slice(slashIndex);
  }

  // 5. Validate publicId format for percent-encoding safety
  if (MALFORMED_PERCENT_REGEX.test(rawPublicId)) {
    throw new RoutePathError("Malformed percent-encoding in route path");
  }

  let decodedPublicId: string;
  try {
    decodedPublicId = decodeURIComponent(rawPublicId);
  } catch {
    throw new RoutePathError("Malformed percent-encoding in route path");
  }

  if (CONTROL_CHARACTERS_REGEX.test(decodedPublicId)) {
    throw new RoutePathError("Route path contains control characters");
  }

  return { publicId: decodedPublicId, rawRemainingPath };
}

/**
 * Waits for the specified delay in milliseconds, cancelling immediately if the client prematurely disconnects.
 *
 * Distinguishes premature connection closure from normal request/response lifecycle completion.
 * Relies exclusively on the ServerResponse lifecycle because IncomingMessage streams can close
 * and auto-destroy after normal request body consumption.
 *
 * Resolves true if the delay completed normally, or false if cancelled by premature client disconnect.
 */
export function delayWithAbort(
  delayMs: number,
  res: Response,
): Promise<boolean> {
  if (delayMs <= 0) {
    return Promise.resolve(true);
  }

  // If the response has already ended or connection was destroyed before delay starts
  if (res.writableEnded || res.destroyed) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let timer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      res.off("close", onPrematureClose);
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const onPrematureClose = () => {
      // Distinguish premature connection closure from normal lifecycle completion:
      // If writableEnded is false, the response was never sent and the client disconnected early.
      if (!res.writableEnded) {
        cleanup();
        resolve(false);
      }
    };

    res.once("close", onPrematureClose);

    timer = setTimeout(() => {
      cleanup();
      if (res.writableEnded || res.destroyed) {
        resolve(false);
      } else {
        resolve(true);
      }
    }, delayMs);
  });
}

/**
 * Default mock response dispatcher:
 * Dispatches the resolved route's selected scenario response (conditional or default).
 *
 * Requirements:
 * 1. Sets the configured statusCode.
 * 2. Applies configured responseHeaders when present.
 * 3. Returns configured responseBody without altering contents.
 * 4. Preserves distinction between SQL NULL and empty string.
 * 5. Suppresses body on all HEAD requests (explicit or GET fallback).
 * 6. Respects bodyless status codes 204, 205, and 304.
 * 7. Applies configured artificial response delay (delayMs) before sending headers or body.
 * 8. Cancels pending delay timer on premature client disconnect without writing to destroyed socket.
 * 9. Returns generic HTTP 500 when default scenario is missing (invariant violation).
 * 10. Never leaks internal database IDs or stack traces.
 */
export async function defaultMockDispatchHandler(
  req: MockResolvedRequest,
  res: Response,
): Promise<void> {
  const scenario =
    req.mockContext.selectedScenario ?? req.mockContext.defaultScenario;

  // Invariant check: Every active route must resolve to a valid scenario.
  // This must never happen, so it is recorded with safe identifiers only: no
  // request body, query values, headers, or API keys.
  if (!scenario) {
    getDefaultLogger().error("mock_dispatch_missing_scenario", {
      requestId: getRequestId(req as unknown as Request),
      method: req.method.toUpperCase(),
      endpointPublicId: req.mockContext?.endpoint?.publicId,
      routeId: req.mockContext?.route?.id,
      path: req.mockContext?.normalizedPath,
    });
    res.status(500).json({
      error: "Internal Server Error",
      message: "An unexpected error occurred",
    });
    return;
  }

  // 1. Connection reset simulation: immediately terminate the underlying connection without sending an HTTP response
  if (scenario.failureType === "connection_reset") {
    if (res.socket && !res.socket.destroyed) {
      res.socket.destroy();
    } else if (!res.destroyed) {
      res.destroy();
    }
    return;
  }

  // 2. Timeout simulation: ignore delayMs, wait simulatedTimeoutMs, then return HTTP 504
  if (scenario.failureType === "timeout") {
    const timeoutMs =
      req.mockContext?.simulatedTimeoutMs ?? DEFAULT_SIMULATED_TIMEOUT_MS;
    const completed = await delayWithAbort(timeoutMs, res);
    if (!completed || res.writableEnded || res.destroyed) {
      return;
    }

    if (req.method.toUpperCase() === "HEAD") {
      res.status(504).end();
      return;
    }

    res.status(504).json({
      error: "Gateway Timeout",
      message: "Gateway Timeout",
    });
    return;
  }

  // 3. Normal responses and http_error: apply configured artificial response delay before transmitting headers or body
  if (scenario.delayMs > 0) {
    const completed = await delayWithAbort(scenario.delayMs, res);
    if (!completed || res.writableEnded || res.destroyed) {
      return;
    }
  }

  res.status(scenario.statusCode);

  // Apply configured response headers
  if (
    scenario.responseHeaders &&
    typeof scenario.responseHeaders === "object"
  ) {
    const nominatedHopByHop = new Set<string>();
    for (const [key, value] of Object.entries(scenario.responseHeaders)) {
      if (key.toLowerCase() === "connection" && typeof value === "string") {
        for (const token of value.split(",")) {
          const normalized = token.trim().toLowerCase();
          if (normalized.length > 0) {
            nominatedHopByHop.add(normalized);
          }
        }
      }
    }

    for (const [key, value] of Object.entries(scenario.responseHeaders)) {
      const lowerKey = key.toLowerCase();
      // Scenario responseHeaders must never override authoritative system CORS headers
      if (lowerKey.startsWith("access-control-")) {
        continue;
      }
      // Strip framing, hop-by-hop, and Connection-nominated headers (defense-in-depth for legacy rows)
      if (isProhibitedResponseHeader(lowerKey) || nominatedHopByHop.has(lowerKey)) {
        continue;
      }
      // Merge scenario Vary tokens with any existing Vary header, preserving Origin
      if (lowerKey === "vary") {
        const currentVary = res.getHeader("vary") as string | undefined;
        res.setHeader("Vary", mergeVaryHeaders(currentVary, String(value)));
        continue;
      }
      res.setHeader(key, value);
    }
  }

  const isHead = req.method.toUpperCase() === "HEAD";
  const isBodyless = BODYLESS_STATUS_CODES.has(scenario.statusCode);

  // Suppress body for HEAD requests while matching content-length if body was present
  if (isHead) {
    if (
      scenario.responseBody !== null &&
      !isBodyless &&
      !res.getHeader("content-length")
    ) {
      res.setHeader(
        "content-length",
        Buffer.byteLength(scenario.responseBody, "utf8"),
      );
    }
    res.end();
    return;
  }

  // Bodyless status codes and SQL NULL bodies produce an empty response body
  if (isBodyless || scenario.responseBody === null) {
    res.end();
    return;
  }

  // Return configured response body as-is (including empty strings)
  res.send(scenario.responseBody);
}

/**
 * Creates the dedicated mock-serving router for ShadowAPI.
 *
 * Implements Task 1 (Mock Route Resolution) and Task 2 (Default Scenario Dispatch).
 */
export function createMockRouter(options: MockRouterOptions): Router {
  const router = Router();
  const dispatch = options.dispatchHandler ?? defaultMockDispatchHandler;

  // Use unparameterized middleware so Express does not prematurely decode
  // percent-encoded slashes (%2F) or reject malformed characters via path-to-regexp.
  router.use(async (req: Request, res: Response, next: NextFunction) => {
    try {
      // 1. Extract endpoint publicId and raw remaining pathname from mount-relative req.url
      let parsed: ParsedMockUrl;
      try {
        parsed = parseMockRequestUrl(req.url);
      } catch (err) {
        if (err instanceof RoutePathError) {
          res.status(400).json({
            error: "Bad Request",
            message: err.message,
          });
          return;
        }
        throw err;
      }

      if (!parsed.publicId) {
        res.status(404).json({
          error: "Not Found",
          message: "Endpoint not found",
        });
        return;
      }

      // 2. Normalize remaining route path using ADR-019 rules
      let normalizedPath: string;
      try {
        normalizedPath = normalizeRoutePath(parsed.rawRemainingPath);
      } catch (err) {
        if (err instanceof RoutePathError) {
          res.status(400).json({
            error: "Bad Request",
            message: err.message,
          });
          return;
        }
        throw err;
      }

      // 3. Resolve endpoint by public ID
      const [endpoint] = await options.db
        .select({
          id: endpoints.id,
          projectId: endpoints.projectId,
          name: endpoints.name,
          publicId: endpoints.publicId,
          isEnabled: endpoints.isEnabled,
        })
        .from(endpoints)
        .where(eq(endpoints.publicId, parsed.publicId));

      // Nonexistent or disabled endpoints are completely invisible and return 404
      if (!endpoint || !endpoint.isEnabled) {
        res.status(404).json({
          error: "Not Found",
          message: "Endpoint not found",
        });
        return;
      }

      // 3.5. CORS Processing & Preflight Handling (ADR-021)
      const originHeader = req.headers.origin;
      let matchedCors: CorsMatchResult | null = null;

      if (originHeader) {
        const corsRules = await options.db
          .select({
            origin: endpointCors.origin,
            allowCredentials: endpointCors.allowCredentials,
          })
          .from(endpointCors)
          .where(eq(endpointCors.endpointId, endpoint.id));

        matchedCors = matchCorsOrigin(corsRules, originHeader);

        if (matchedCors) {
          res.setHeader("Access-Control-Allow-Origin", matchedCors.origin);
          if (matchedCors.allowCredentials && matchedCors.origin !== "*") {
            res.setHeader("Access-Control-Allow-Credentials", "true");
          }
          res.setHeader(
            "Vary",
            appendVaryOrigin(res.getHeader("vary") as string | undefined),
          );
        }
      }

      // Check for CORS preflight request: OPTIONS + Origin + Access-Control-Request-Method
      const requestMethodHeader = req.headers["access-control-request-method"];
      const hasValidRequestMethod = Array.isArray(requestMethodHeader)
        ? requestMethodHeader.some((m) => typeof m === "string" && m.trim().length > 0)
        : typeof requestMethodHeader === "string" && requestMethodHeader.trim().length > 0;

      const isPreflight =
        req.method.toUpperCase() === "OPTIONS" &&
        Boolean(originHeader) &&
        hasValidRequestMethod;

      if (isPreflight) {
        if (matchedCors) {
          // Preflight matched an allowed origin
          const requestHeaders = req.headers["access-control-request-headers"];
          const validatedHeaders =
            parseAndValidateAccessControlRequestHeaders(requestHeaders);

          if (validatedHeaders === null) {
            // Malformed Access-Control-Request-Headers returns HTTP 400 Bad Request with CORS headers attached
            res.status(400).json({
              error: "Bad Request",
              message: "Malformed Access-Control-Request-Headers",
            });
            return;
          }

          if (validatedHeaders.length > 0) {
            res.setHeader(
              "Access-Control-Allow-Headers",
              validatedHeaders.join(", "),
            );
          }

          res.setHeader(
            "Access-Control-Allow-Methods",
            ALLOWED_METHODS_ORDER.join(", "),
          );
          res.setHeader("Access-Control-Max-Age", "86400");
          res.status(204).end();
          return;
        }

        // Unmatched or malformed origin preflight: do not return CORS headers, fall through to normal mock routing
      }

      // 3.6. Mock Runtime API Key Authentication (ADR-021)
      const extraction = extractMockApiKeyCredentials(req.rawHeaders ?? []);
      const candidateKeyHash =
        extraction.kind === "valid" ? hashApiKey(extraction.key) : null;

      const authResult = await options.db.execute<MockAuthEvaluationRow>(sql`
        SELECT
          EXISTS (SELECT 1 FROM api_keys WHERE endpoint_id = ${endpoint.id}::uuid) AS "hasKeys",
          k.id,
          k.key_hash AS "keyHash",
          k.revoked_at AS "revokedAt",
          (k.expires_at IS NOT NULL AND k.expires_at <= NOW()) AS "isExpired"
        FROM (SELECT 1) AS _d
        LEFT JOIN api_keys k
          ON k.endpoint_id = ${endpoint.id}::uuid AND k.key_hash = ${candidateKeyHash};
      `);

      const authRow = (authResult.rows && authResult.rows[0]) as
        | MockAuthEvaluationRow
        | undefined;
      const hasKeys = Boolean(authRow?.hasKeys);

      if (hasKeys) {
        if (extraction.kind === "none") {
          res.status(401).json({
            error: "Unauthorized",
            message: "API key required",
          });
          return;
        }

        if (
          extraction.kind === "conflicting_headers" ||
          extraction.kind === "conflicting_duplicates"
        ) {
          res.status(400).json({
            error: "Bad Request",
            message: "Conflicting API key headers provided",
          });
          return;
        }

        if (extraction.kind === "malformed_authorization") {
          if (extraction.hasXApiKey) {
            res.status(400).json({
              error: "Bad Request",
              message: "Conflicting or malformed authorization headers provided",
            });
            return;
          }
          res.status(401).json({
            error: "Unauthorized",
            message: "Invalid API key",
          });
          return;
        }

        // extraction.kind === "valid"
        if (!authRow?.id) {
          res.status(401).json({
            error: "Unauthorized",
            message: "Invalid API key",
          });
          return;
        }

        if (authRow.revokedAt !== null) {
          res.status(401).json({
            error: "Unauthorized",
            message: "API key has been revoked",
          });
          return;
        }

        if (authRow.isExpired) {
          res.status(401).json({
            error: "Unauthorized",
            message: "API key has expired",
          });
          return;
        }
      }

      // 4. Query enabled routes for this endpoint and normalized path, joined with their default scenario
      const matchedRoutes = await options.db
        .select({
          id: routes.id,
          endpointId: routes.endpointId,
          method: routes.method,
          path: routes.path,
          isEnabled: routes.isEnabled,
          createdAt: routes.createdAt,
          updatedAt: routes.updatedAt,
          defaultScenarioId: scenarios.id,
          defaultScenarioName: scenarios.name,
          defaultScenarioStatusCode: scenarios.statusCode,
          defaultScenarioHeaders: scenarios.responseHeaders,
          defaultScenarioBody: scenarios.responseBody,
          defaultScenarioDelayMs: scenarios.delayMs,
          defaultScenarioFailureType: scenarios.failureType,
          defaultScenarioCreatedAt: scenarios.createdAt,
        })
        .from(routes)
        .leftJoin(
          scenarios,
          and(
            eq(scenarios.routeId, routes.id),
            eq(scenarios.isDefault, true),
          ),
        )
        .where(
          and(
            eq(routes.endpointId, endpoint.id),
            eq(routes.path, normalizedPath),
            eq(routes.isEnabled, true),
          ),
        );

      // If no enabled routes exist at this path (or all are disabled), return 404
      if (matchedRoutes.length === 0) {
        res.status(404).json({
          error: "Not Found",
          message: "Route not found",
        });
        return;
      }

      // 5. HTTP Method Matching
      const reqMethod = req.method.toUpperCase();
      let selectedRoute = matchedRoutes.find((r) => r.method === reqMethod);
      let matchType: MockMatchType = "exact";

      // Explicit HEAD takes precedence over GET fallback; fallback only if no explicit HEAD
      if (!selectedRoute && reqMethod === "HEAD") {
        const getFallback = matchedRoutes.find((r) => r.method === "GET");
        if (getFallback) {
          selectedRoute = getFallback;
          matchType = "head_fallback";
        }
      }

      // 6. Handle unsupported methods (405 Method Not Allowed)
      if (!selectedRoute) {
        const enabledMethods = new Set(matchedRoutes.map((r) => r.method));
        // Include HEAD in Allow header whenever GET is enabled
        if (enabledMethods.has("GET")) {
          enabledMethods.add("HEAD");
        }

        const allowMethods = ALLOWED_METHODS_ORDER.filter((m) =>
          enabledMethods.has(m),
        );
        const allowHeader = allowMethods.join(", ");

        res.setHeader("Allow", allowHeader);
        res.status(405).json({
          error: "Method Not Allowed",
          message: `Method ${reqMethod} not allowed for path '${normalizedPath}'. Allowed methods: ${allowHeader}`,
        });
        return;
      }

      // 7. Atomic monthly quota admission
      const admission = await admitProjectRequest(options.db, {
        projectId: endpoint.projectId,
        defaultQuotaLimit: options.defaultQuotaLimit,
      });

      if (!admission.admitted) {
        if (reqMethod === "HEAD") {
          res.status(429).end();
          return;
        }

        res.status(429).json({
          error: "Too Many Requests",
          message: "Monthly request quota exhausted",
        });
        return;
      }

      // 8. Begin monotonic timing and register completion listeners for asynchronous history recording
      const startHrtime = process.hrtime.bigint();

      const historyContext: {
        routeId: string | null;
        scenarioId: string | null;
        scenarioName: string | null;
        delayMs: number;
        failureType: ScenarioFailureType | null;
        matched: boolean;
      } = {
        routeId: selectedRoute.id,
        scenarioId: null,
        scenarioName: null,
        delayMs: 0,
        failureType: null,
        matched: false,
      };

      let historyRecorded = false;
      const recordHistoryOnce = () => {
        if (historyRecorded) {
          return;
        }
        historyRecorded = true;

        const endHrtime = process.hrtime.bigint();
        const durationMs = Math.max(
          0,
          Math.round(Number(endHrtime - startHrtime) / 1_000_000),
        );

        let statusCode: number | null = null;
        if (historyContext.failureType === "connection_reset") {
          statusCode = res.headersSent ? res.statusCode : null;
        } else if (res.headersSent || res.writableEnded) {
          statusCode = res.statusCode;
        }

        const historyWrite = recordMockRequestHistory(options.db, {
          projectId: endpoint.projectId,
          endpointId: endpoint.id,
          routeId: historyContext.routeId,
          scenarioId: historyContext.scenarioId,
          scenarioName: historyContext.scenarioName,
          httpMethod: reqMethod,
          path: normalizedPath,
          statusCode,
          durationMs,
          delayMs: historyContext.delayMs,
          matched: historyContext.matched,
          failureType: historyContext.failureType,
        });

        if (options.historyTracker) {
          void options.historyTracker.track(historyWrite);
        } else {
          historyWrite.catch((err) => {
            getDefaultLogger().error("mock_history_write_failed", {
              requestId: getRequestId(req),
              message: `Failed to record request history: ${toSafeErrorMessage(err)}`,
            });
          });
        }
      };

      res.once("finish", recordHistoryOnce);
      res.once("close", recordHistoryOnce);

      // 9. Extract default scenario context if present
      const defaultScenario: MockDefaultScenarioContext | null =
        selectedRoute.defaultScenarioId && selectedRoute.defaultScenarioStatusCode !== null
          ? {
              id: selectedRoute.defaultScenarioId,
              statusCode: selectedRoute.defaultScenarioStatusCode,
              responseHeaders:
                selectedRoute.defaultScenarioHeaders as Record<string, string> | null,
              responseBody: selectedRoute.defaultScenarioBody,
              delayMs: selectedRoute.defaultScenarioDelayMs ?? 0,
              failureType: selectedRoute.defaultScenarioFailureType ?? null,
            }
          : null;

      // 10. Evaluate conditional scenarios for this route
      let selectedScenario: MockScenarioContext | null = null;

      const conditionalScenarioRows = await options.db
        .select({
          id: scenarios.id,
          name: scenarios.name,
          priority: scenarios.priority,
          statusCode: scenarios.statusCode,
          responseHeaders: scenarios.responseHeaders,
          responseBody: scenarios.responseBody,
          delayMs: scenarios.delayMs,
          failureType: scenarios.failureType,
          createdAt: scenarios.createdAt,
        })
        .from(scenarios)
        .where(
          and(
            eq(scenarios.routeId, selectedRoute.id),
            eq(scenarios.isDefault, false),
          ),
        );

      if (conditionalScenarioRows.length > 0) {
        const scenarioIds = conditionalScenarioRows.map((s) => s.id);
        const conditionRows = await options.db
          .select({
            id: scenarioConditions.id,
            scenarioId: scenarioConditions.scenarioId,
            source: scenarioConditions.source,
            property: scenarioConditions.property,
            operator: scenarioConditions.operator,
            value: scenarioConditions.value,
          })
          .from(scenarioConditions)
          .where(inArray(scenarioConditions.scenarioId, scenarioIds));

        const conditionsByScenarioId = new Map<string, ScenarioConditionRecord[]>();
        for (const row of conditionRows) {
          const conditionRecord: ScenarioConditionRecord = {
            id: row.id,
            scenarioId: row.scenarioId,
            source: row.source as ConditionSource,
            property: row.property,
            operator: row.operator as ConditionOperator,
            value: row.value,
          };
          const list = conditionsByScenarioId.get(row.scenarioId);
          if (list) {
            list.push(conditionRecord);
          } else {
            conditionsByScenarioId.set(row.scenarioId, [conditionRecord]);
          }
        }

        interface RouteScenarioCandidate extends MockScenarioContext, EvaluatableScenario {
          priority: number;
          conditions: ScenarioConditionRecord[];
        }

        const candidateScenarios: RouteScenarioCandidate[] = conditionalScenarioRows.map((s) => ({
          id: s.id,
          name: s.name,
          isDefault: false,
          priority: s.priority ?? 0,
          createdAt: s.createdAt,
          statusCode: s.statusCode,
          responseHeaders: s.responseHeaders as Record<string, string> | null,
          responseBody: s.responseBody,
          delayMs: s.delayMs,
          failureType: s.failureType,
          conditions: conditionsByScenarioId.get(s.id) ?? [],
        }));

        const requestData: MockRequestData = {
          headers: req.headers,
          query: req.query as Record<string, string | string[] | undefined>,
          body: req.body,
        };

        selectedScenario = selectMatchingScenario(candidateScenarios, requestData);
      }

      // If no conditional scenario matched, fall back to the default scenario
      if (!selectedScenario && defaultScenario && selectedRoute.defaultScenarioName) {
        selectedScenario = {
          id: defaultScenario.id,
          name: selectedRoute.defaultScenarioName,
          isDefault: true,
          priority: null,
          createdAt: selectedRoute.defaultScenarioCreatedAt ?? new Date(),
          statusCode: defaultScenario.statusCode,
          responseHeaders: defaultScenario.responseHeaders,
          responseBody: defaultScenario.responseBody,
          delayMs: selectedRoute.defaultScenarioDelayMs ?? 0,
          failureType: selectedRoute.defaultScenarioFailureType ?? null,
        };
      }

      if (selectedScenario) {
        historyContext.scenarioId = selectedScenario.id;
        historyContext.scenarioName = selectedScenario.name;
        historyContext.delayMs = selectedScenario.delayMs;
        historyContext.failureType = selectedScenario.failureType;
        historyContext.matched = true;
      }

      // 11. Store execution context on request
      const context: MockResolutionContext = {
        endpoint,
        route: {
          id: selectedRoute.id,
          endpointId: selectedRoute.endpointId,
          method: selectedRoute.method,
          path: selectedRoute.path,
          isEnabled: selectedRoute.isEnabled,
          createdAt: selectedRoute.createdAt,
          updatedAt: selectedRoute.updatedAt,
        },
        matchType,
        normalizedPath,
        defaultScenario,
        selectedScenario,
        simulatedTimeoutMs:
          options.simulatedTimeoutMs ?? DEFAULT_SIMULATED_TIMEOUT_MS,
      };
      req.mockContext = context;

      // 12. Hand control to downstream scenario dispatch handler
      await dispatch(req as MockResolvedRequest, res, next);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
