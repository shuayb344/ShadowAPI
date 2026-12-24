import type { Request, RequestHandler } from "express";

import { getDefaultLogger } from "../logging/logger.js";
import { getRequestId } from "../logging/request-id.middleware.js";
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  VERIFIED_CLIENT_IP_HEADER,
  canonicalizeIpAddress,
  validateClientIpSigningSecret,
  verifyClientIpSignature,
  type HeaderValueInput,
  type VerifyClientIpFailureReason,
} from "./client-ip-signature.js";

const DEFAULT_LOG_THROTTLE_WINDOW_MS = 10_000;
const MAX_LOG_METHOD_LENGTH = 16;
const MAX_LOG_PATH_LENGTH = 128;

/**
 * Exact public OAuth 2.1, JWKS, and discovery paths contacted directly by
 * external MCP clients or browsers without going through the Next.js Vercel
 * auth proxy. Browser-proxied routes (including `/api/auth/oauth2/consent`,
 * `/api/auth/sign-in/*`, and `/api/auth/get-session`) are deliberately excluded
 * and continue requiring HMAC-signed client-IP headers in production.
 */
const PUBLIC_OAUTH_EXACT_PATHS = new Set([
  "/api/auth/oauth2/authorize",
  "/api/auth/oauth2/token",
  "/api/auth/oauth2/revoke",
  "/api/auth/oauth2/introspect",
  "/api/auth/jwks",
  "/api/auth/.well-known/oauth-authorization-server",
  "/api/auth/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server",
  "/.well-known/oauth-protected-resource",
]);

export function isPublicOAuthPath(pathname: string): boolean {
  const collapsed = pathname.replace(/\/+/g, "/");
  const normalized =
    collapsed.length > 1 && collapsed.endsWith("/")
      ? collapsed.slice(0, -1)
      : collapsed;
  return PUBLIC_OAUTH_EXACT_PATHS.has(normalized.toLowerCase());
}

export interface AuthProxyIpRejectedLog {
  event: "auth_proxy_ip_rejected";
  reason: VerifyClientIpFailureReason;
  method: string;
  path: string;
  /** Correlation identifier of the rejected request, when one was assigned. */
  requestId?: string;
  /**
   * Rejections suppressed by the throttle window before this record. It is
   * present only when at least one rejection was suppressed; the throttle
   * timing itself is unchanged.
   */
  suppressedCount?: number;
}

export interface AuthClientIpMiddlewareOptions {
  /**
   * When `true` (production), requests to `/api/auth/*` must present valid
   * HMAC-signed proxy client-IP headers; unsigned or invalid requests are
   * rejected with HTTP 403 before Better Auth runs.
   * When `false` (development/test), direct local authentication falls back
   * strictly to the sanitized socket remote address without trusting
   * `X-Forwarded-For`, `X-Real-IP`, or `x-shadowapi-verified-ip`.
   */
  requireSignedProxyIp?: boolean;
  secret?: string;
  previousSecret?: string;
  now?: () => number;
  maxSkewSeconds?: number;
  logWarning?: (entry: AuthProxyIpRejectedLog) => void;
  logThrottleWindowMs?: number;
}

function assertMiddlewareConfig(options: AuthClientIpMiddlewareOptions): void {
  const requireSignedProxyIp = options.requireSignedProxyIp === true;

  if (requireSignedProxyIp) {
    const check = validateClientIpSigningSecret(options.secret);
    if (!check.ok) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_SECRET must be set to at least 32 UTF-8 bytes with no leading or trailing whitespace in production",
      );
    }
  } else if (options.secret !== undefined) {
    const check = validateClientIpSigningSecret(options.secret);
    if (!check.ok) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_SECRET must be at least 32 UTF-8 bytes with no leading or trailing whitespace",
      );
    }
  }

  if (options.previousSecret !== undefined) {
    if (options.secret === undefined) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET requires AUTH_PROXY_CLIENT_IP_SECRET to be set",
      );
    }
    const prevCheck = validateClientIpSigningSecret(options.previousSecret);
    if (!prevCheck.ok) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET must be at least 32 UTF-8 bytes with no leading or trailing whitespace",
      );
    }
  }
}

function readRequestHeader(req: Request, headerName: string): HeaderValueInput {
  const distinct = (
    req as { headersDistinct?: Record<string, string[] | undefined> }
  ).headersDistinct?.[headerName];

  if (Array.isArray(distinct)) {
    if (distinct.length === 0) {
      return undefined;
    }
    if (distinct.length === 1) {
      return distinct[0];
    }
    return distinct;
  }

  return req.headers[headerName];
}

function stripAuthProxyIpHeaders(req: Request): void {
  delete req.headers[CLIENT_IP_HEADER];
  delete req.headers[CLIENT_IP_TIMESTAMP_HEADER];
  delete req.headers[CLIENT_IP_SIGNATURE_HEADER];
  delete req.headers[VERIFIED_CLIENT_IP_HEADER];
}

function extractCanonicalPathname(req: Request): string {
  const raw =
    typeof req.originalUrl === "string" && req.originalUrl.length > 0
      ? req.originalUrl
      : req.url || "/";
  const queryIndex = raw.indexOf("?");
  return queryIndex === -1 ? raw : raw.slice(0, queryIndex);
}

function sanitizeLogValue(raw: unknown, maxLength: number): string {
  if (typeof raw !== "string") {
    return "";
  }
  // eslint-disable-next-line no-control-regex
  const stripped = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  return stripped.length > maxLength ? stripped.slice(0, maxLength) : stripped;
}

function defaultWarnLogger(entry: AuthProxyIpRejectedLog): void {
  const { event, ...fields } = entry;
  getDefaultLogger().warn(event, fields);
}

/**
 * Globally strips incoming `x-shadowapi-verified-ip` headers ahead of all routes
 * so untrusted callers can never inject verified client-IP metadata.
 */
export const sanitizeVerifiedClientIpHeader: RequestHandler = (
  req,
  _res,
  next,
) => {
  delete req.headers[VERIFIED_CLIENT_IP_HEADER];
  next();
};

/**
 * Express middleware enforcing client-IP trust on `/api/auth/*` ahead of
 * Better Auth's Node handler and body parsing.
 */
export function createAuthClientIpMiddleware(
  options: AuthClientIpMiddlewareOptions = {},
): RequestHandler {
  assertMiddlewareConfig(options);

  const requireSignedProxyIp = options.requireSignedProxyIp === true;
  const now = options.now ?? Date.now;
  const logWarning = options.logWarning ?? defaultWarnLogger;
  const logThrottleWindowMs =
    options.logThrottleWindowMs ?? DEFAULT_LOG_THROTTLE_WINDOW_MS;
  interface ThrottleEntry {
    lastLoggedMs: number;
    suppressed: number;
  }

  const throttleByReason = new Map<VerifyClientIpFailureReason, ThrottleEntry>();

  function emitThrottledRejectionLog(
    reason: VerifyClientIpFailureReason,
    req: Request,
    pathname: string,
    currentTimeMs: number,
  ): void {
    const previous = throttleByReason.get(reason);
    if (
      previous !== undefined &&
      currentTimeMs - previous.lastLoggedMs < logThrottleWindowMs
    ) {
      // Counting a suppressed rejection does not change when the next record is
      // written, so the throttle semantics stay exactly as they were.
      previous.suppressed += 1;
      return;
    }

    const suppressedCount = previous?.suppressed ?? 0;
    throttleByReason.set(reason, {
      lastLoggedMs: currentTimeMs,
      suppressed: 0,
    });

    const requestId = getRequestId(req);

    logWarning({
      event: "auth_proxy_ip_rejected",
      reason,
      method: sanitizeLogValue(
        req.method?.toUpperCase(),
        MAX_LOG_METHOD_LENGTH,
      ),
      path: sanitizeLogValue(pathname, MAX_LOG_PATH_LENGTH),
      ...(requestId === undefined ? {} : { requestId }),
      ...(suppressedCount > 0 ? { suppressedCount } : {}),
    });
  }

  return (req, res, next) => {
    if (!requireSignedProxyIp) {
      stripAuthProxyIpHeaders(req);
      const remoteAddress = req.socket?.remoteAddress;
      const canonicalSocketIp =
        typeof remoteAddress === "string"
          ? canonicalizeIpAddress(remoteAddress)
          : null;

      if (canonicalSocketIp) {
        req.headers[VERIFIED_CLIENT_IP_HEADER] = canonicalSocketIp;
      }
      next();
      return;
    }

    const pathname = extractCanonicalPathname(req);

    if (isPublicOAuthPath(pathname)) {
      stripAuthProxyIpHeaders(req);
      const rawIp =
        typeof req.ip === "string" && req.ip.length > 0
          ? req.ip
          : req.socket?.remoteAddress;
      const canonicalIp =
        typeof rawIp === "string" ? canonicalizeIpAddress(rawIp) : null;

      if (canonicalIp) {
        req.headers[VERIFIED_CLIENT_IP_HEADER] = canonicalIp;
      }
      next();
      return;
    }

    const ipHeader = readRequestHeader(req, CLIENT_IP_HEADER);
    const timestampHeader = readRequestHeader(req, CLIENT_IP_TIMESTAMP_HEADER);
    const signatureHeader = readRequestHeader(req, CLIENT_IP_SIGNATURE_HEADER);

    stripAuthProxyIpHeaders(req);

    const currentTimeMs = now();

    const verification = verifyClientIpSignature({
      ipHeader,
      timestampHeader,
      signatureHeader,
      method: req.method,
      pathname,
      secret: options.secret!,
      previousSecret: options.previousSecret,
      nowMs: currentTimeMs,
      maxSkewSeconds: options.maxSkewSeconds,
    });

    if (!verification.valid) {
      emitThrottledRejectionLog(
        verification.reason,
        req,
        pathname,
        currentTimeMs,
      );
      res
        .status(403)
        .setHeader("Cache-Control", "no-store")
        .json({
          error: "Forbidden",
          message: "Client IP verification failed",
        });
      return;
    }

    req.headers[VERIFIED_CLIENT_IP_HEADER] = verification.canonicalIp;
    next();
  };
}
