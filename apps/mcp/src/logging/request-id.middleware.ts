import { randomUUID } from "node:crypto";
import type { Request, RequestHandler } from "express";
import { getCurrentRequestId, runWithRequestId } from "./request-context.js";

export const REQUEST_ID_HEADER = "X-Request-Id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

interface RequestWithId extends Request {
  requestId?: string;
}

export function isValidRequestId(value: unknown): value is string {
  return typeof value === "string" && REQUEST_ID_PATTERN.test(value);
}

export function getRequestId(req: Request): string | undefined {
  const fromReq = (req as RequestWithId).requestId;
  if (typeof fromReq === "string" && fromReq.length > 0) {
    return fromReq;
  }
  return getCurrentRequestId();
}

/**
 * Resolves a safe correlation ID for each incoming request:
 * 1. Preserves an existing valid request ID in `AsyncLocalStorage` if present.
 * 2. Otherwise accepts a valid inbound `X-Request-Id` header.
 * 3. Otherwise generates a fresh UUIDv4.
 *
 * Sets `X-Request-Id` on the response and binds the ID via `AsyncLocalStorage`
 * for downstream tool execution, token exchange, and REST API calls.
 */
export function createRequestIdMiddleware(): RequestHandler {
  return (req, res, next) => {
    const existingContextId = getCurrentRequestId();
    const rawHeader = req.headers["x-request-id"];
    const headerCandidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

    const requestId = isValidRequestId(existingContextId)
      ? existingContextId
      : isValidRequestId(headerCandidate)
        ? headerCandidate
        : randomUUID();

    (req as RequestWithId).requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);

    runWithRequestId(requestId, () => {
      next();
    });
  };
}
