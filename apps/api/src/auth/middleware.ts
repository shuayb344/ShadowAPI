import type { RequestHandler } from "express";
import { fromNodeHeaders } from "better-auth/node";

import type { Database } from "../db/client.js";
import { SHADOWAPI_OAUTH_SCOPES, type Auth } from "./auth.js";
import {
  DelegatedAuthError,
  verifyDelegatedAccessToken,
} from "./delegated-jwt.js";

export type ShadowApiOAuthScope = (typeof SHADOWAPI_OAUTH_SCOPES)[number];

const APPROVED_SCOPE_SET = new Set<string>(SHADOWAPI_OAUTH_SCOPES);

export interface RequireAuthOptions {
  /** Database handle used to verify delegated JWT subject existence. */
  db?: Database;
  /** Expected JWT `iss` claim (typically `config.baseUrl`). */
  issuer?: string;
  /** Expected JWT `aud` claim (typically `oauth.apiResourceUrl`). */
  audience?: string;
  /** Optional verifier override for unit testing. */
  verifyDelegatedToken?: typeof verifyDelegatedAccessToken;
}

type ParsedAuthorizationHeader =
  | { kind: "absent" }
  | { kind: "bearer"; token: string }
  | { kind: "invalid"; message: string };

/**
 * Parses `req.headers.authorization` strictly.
 *
 * Security invariants:
 * - Only an absent `Authorization` header (`undefined`) allows falling back to
 *   Better Auth browser session cookies.
 * - Multiple `Authorization` headers, empty headers, unsupported schemes, or
 *   malformed `Bearer` headers are rejected as `invalid` so explicit
 *   credentials never silently fall back to cookie authentication.
 */
function parseAuthorizationHeader(
  rawHeader: string | string[] | undefined,
): ParsedAuthorizationHeader {
  if (rawHeader === undefined) {
    return { kind: "absent" };
  }

  if (typeof rawHeader !== "string") {
    return { kind: "invalid", message: "Invalid authorization header" };
  }

  const trimmed = rawHeader.trim();
  if (trimmed.length === 0) {
    return { kind: "invalid", message: "Invalid authorization header" };
  }

  const separatorMatch = /^([^\s]+)\s+(.+)$/.exec(trimmed);
  if (!separatorMatch) {
    return { kind: "invalid", message: "Invalid authorization header" };
  }

  const scheme = separatorMatch[1]!;
  const credentials = separatorMatch[2]!.trim();

  if (scheme.toLowerCase() !== "bearer") {
    return { kind: "invalid", message: "Unsupported authentication scheme" };
  }

  if (credentials.length === 0 || /\s/.test(credentials)) {
    return { kind: "invalid", message: "Invalid authorization header" };
  }

  return { kind: "bearer", token: credentials };
}

/**
 * Creates Express middleware that authenticates either:
 * 1. Explicit `Authorization: Bearer <jwt>` delegated OAuth access tokens, or
 * 2. Better Auth browser sessions (only when no `Authorization` header is sent).
 *
 * Explicit Bearer credentials take strict precedence over cookies and never
 * fall back to session authentication on failure.
 *
 * Note on rate limiting: management routers mount `createManagementRateLimiter`
 * immediately after `requireAuth`, so unauthenticated and invalid-token
 * requests are rejected with HTTP 401/503 before consuming any user bucket.
 */
export function requireAuth(
  auth: Auth,
  options: RequireAuthOptions = {},
): RequestHandler {
  return async (req, res, next) => {
    try {
      const parsedAuth = parseAuthorizationHeader(req.headers.authorization);

      if (parsedAuth.kind === "invalid") {
        res.setHeader?.("WWW-Authenticate", 'Bearer error="invalid_request"');
        res.status(401).json({
          error: "Unauthorized",
          message: parsedAuth.message,
        });
        return;
      }

      if (parsedAuth.kind === "bearer") {
        const verifyToken =
          options.verifyDelegatedToken ?? verifyDelegatedAccessToken;

        if (
          !options.verifyDelegatedToken &&
          (!options.db || !options.issuer || !options.audience)
        ) {
          res.status(401).json({
            error: "Unauthorized",
            message: "Authentication required",
          });
          return;
        }

        try {
          const oauthContext = await verifyToken(parsedAuth.token, {
            auth,
            db: options.db as Database,
            issuer: options.issuer ?? "",
            audience: options.audience ?? "",
          });

          req.user = oauthContext.user;
          req.session = undefined;
          req.authContext = oauthContext;
          next();
          return;
        } catch (error) {
          if (error instanceof DelegatedAuthError) {
            if (error.statusCode === 503) {
              res.status(503).json({
                error: "Service Unavailable",
                message: error.message,
              });
              return;
            }

            res.setHeader?.(
              "WWW-Authenticate",
              `Bearer error="${error.code}"`,
            );
            res.status(401).json({
              error: "Unauthorized",
              message: error.message,
            });
            return;
          }

          next(error);
          return;
        }
      }

      const headers = fromNodeHeaders(req.headers);
      const session = await auth.api.getSession({ headers });

      if (!session) {
        res.status(401).json({
          error: "Unauthorized",
          message: "Authentication required",
        });
        return;
      }

      req.user = session.user;
      req.session = session.session;
      req.authContext = {
        kind: "session",
        user: session.user,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

/**
 * Enforces that delegated OAuth identities hold every required scope.
 *
 * Browser sessions (`kind: "session"`) pass through, preserving existing
 * session authorization and ownership checks. Write scopes never implicitly
 * grant read scopes. Missing scopes respond with HTTP 403 and an RFC 6750
 * `WWW-Authenticate` `insufficient_scope` challenge.
 */
export function requireScope(
  ...requiredScopes: ShadowApiOAuthScope[]
): RequestHandler {
  if (requiredScopes.length === 0) {
    throw new Error("requireScope requires at least one scope");
  }

  const uniqueScopes: ShadowApiOAuthScope[] = [];
  const seen = new Set<string>();
  for (const scope of requiredScopes) {
    if (typeof scope !== "string" || !APPROVED_SCOPE_SET.has(scope)) {
      throw new Error(`Invalid OAuth scope: ${String(scope)}`);
    }
    if (!seen.has(scope)) {
      seen.add(scope);
      uniqueScopes.push(scope);
    }
  }

  return (req, res, next) => {
    const authContext = req.authContext;
    if (!authContext || !req.user) {
      res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required",
      });
      return;
    }

    if (authContext.kind === "session") {
      next();
      return;
    }

    if (authContext.kind !== "oauth") {
      res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required",
      });
      return;
    }

    const missingScopes = uniqueScopes.filter(
      (scope) => !authContext.scopes.has(scope),
    );
    if (missingScopes.length > 0) {
      res.setHeader?.(
        "WWW-Authenticate",
        `Bearer error="insufficient_scope", scope="${missingScopes.join(" ")}"`,
      );
      res.status(403).json({
        error: "insufficient_scope",
        message: "Insufficient scope",
      });
      return;
    }

    next();
  };
}

/**
 * Restricts an operation to authenticated browser sessions (`kind: "session"`).
 *
 * Unauthenticated requests receive HTTP 401; delegated OAuth identities
 * receive HTTP 403.
 */
export function requireSessionOnly(): RequestHandler {
  return (req, res, next) => {
    const authContext = req.authContext;
    if (!authContext || !req.user) {
      res.status(401).json({
        error: "Unauthorized",
        message: "Authentication required",
      });
      return;
    }

    if (authContext.kind === "session") {
      next();
      return;
    }

    if (authContext.kind === "oauth") {
      res.status(403).json({
        error: "Forbidden",
        message: "This operation requires a browser session",
      });
      return;
    }

    res.status(401).json({
      error: "Unauthorized",
      message: "Authentication required",
    });
  };
}

/**
 * Enforces read/write OAuth scopes by HTTP method (`GET`/`HEAD` -> `read`,
 * `POST`/`PATCH`/`PUT`/`DELETE` -> `write`, all other methods -> session-only).
 */
export function createMethodScopeGuard(scopes: {
  read: ShadowApiOAuthScope;
  write: ShadowApiOAuthScope;
}): RequestHandler {
  const readGuard = requireScope(scopes.read);
  const writeGuard = requireScope(scopes.write);
  const fallbackDeny = requireSessionOnly();

  return (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === "GET" || method === "HEAD") {
      readGuard(req, res, next);
      return;
    }
    if (
      method === "POST" ||
      method === "PATCH" ||
      method === "PUT" ||
      method === "DELETE"
    ) {
      writeGuard(req, res, next);
      return;
    }
    fallbackDeny(req, res, next);
  };
}
