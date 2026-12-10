import { randomUUID } from "node:crypto";

import type { Request, RequestHandler } from "express";

/**
 * Request correlation middleware.
 *
 * An incoming `X-Request-Id` is reused only when it matches
 * `^[A-Za-z0-9._-]{1,128}$`. Anything else — missing, blank, oversized,
 * malformed, containing control characters, or sent as repeated headers — is
 * replaced by a fresh UUID. The value is attached to `req.id` and returned in
 * the `X-Request-Id` response header, so success and error responses both carry
 * it.
 *
 * The identifier is for correlation only. It never influences authentication,
 * authorization, rate limiting, routing, or any other security decision.
 */

/** Response header that carries the request identifier. */
export const REQUEST_ID_HEADER = "X-Request-Id";

/** Header name as Node.js stores it in `req.headers`. */
export const REQUEST_ID_HEADER_NAME = "x-request-id";

/** Accepted shape of an incoming identifier. */
export const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export interface RequestIdMiddlewareOptions {
  /** Identifier generator. Defaults to `crypto.randomUUID`. */
  generate?: () => string;
}

/** Returns true when an incoming header value may be reused as the ID. */
export function isValidRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID_PATTERN.test(value);
}

/** Returns the request identifier assigned to a request, when present. */
export function getRequestId(req: Request): string | undefined {
  const id = (req as Request & { id?: unknown }).id;

  return typeof id === "string" && id.length > 0 ? id : undefined;
}

/**
 * Creates the middleware that assigns `req.id` and sets the response header.
 * Mount it first, so every later middleware, route, and error handler can use
 * the identifier.
 */
export function createRequestIdMiddleware(
  options: RequestIdMiddlewareOptions = {},
): RequestHandler {
  const generate = options.generate ?? (() => randomUUID());

  return (req, res, next) => {
    const incoming = req.headers[REQUEST_ID_HEADER_NAME];
    const requestId = isValidRequestId(incoming) ? incoming : generate();

    req.id = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    next();
  };
}
