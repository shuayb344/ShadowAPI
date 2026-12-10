import type { Request, RequestHandler } from "express";

import {
  assertPositiveInteger,
  createFixedWindowStore,
} from "./rate-limit.middleware.js";
import type {
  FixedWindowRateLimitStore,
  RateLimitOptions,
} from "./rate-limit.types.js";

/**
 * Management API rate limiting (ADR-027).
 *
 * Identity is the authenticated user ID attached by `requireAuth`. The
 * middleware runs after authentication and before any management handler, so:
 *
 * - unauthenticated requests are already rejected with 401 and never consume a
 *   bucket;
 * - users behind one shared NAT each have their own bucket;
 * - a client-supplied header or body value is never used as identity.
 *
 * The limiter is in-process, like the existing `/mock` limiter. One Render
 * instance owns one bucket set; a multi-instance deployment multiplies the
 * effective limit per instance. Storage is bounded by `maxTrackedKeys` with
 * lazy expiry and FIFO eviction.
 */

export const DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_MANAGEMENT_RATE_LIMIT_MAX = 600;
export const DEFAULT_MANAGEMENT_RATE_LIMIT_MAX_TRACKED_KEYS = 10_000;
export const MANAGEMENT_RATE_LIMIT_MESSAGE =
  "Too many management requests, please try again later";

export interface ManagementRateLimitMiddleware extends RequestHandler {
  store: FixedWindowRateLimitStore | null;
}

function userKey(req: Request): string | null {
  const userId = req.user?.id;

  return typeof userId === "string" && userId.length > 0
    ? `user:${userId}`
    : null;
}

/**
 * Creates the authenticated per-user management limiter.
 *
 * A request without an authenticated user is passed through: authentication
 * runs first, so this only happens if the middleware is mounted incorrectly.
 */
export function createManagementRateLimiter(
  options: RateLimitOptions = {},
): ManagementRateLimitMiddleware {
  const windowMs = assertPositiveInteger(
    options.windowMs ?? DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
    "windowMs",
  );
  const maxRequests = assertPositiveInteger(
    options.maxRequests ?? DEFAULT_MANAGEMENT_RATE_LIMIT_MAX,
    "maxRequests",
  );
  const maxTrackedKeys = assertPositiveInteger(
    options.maxTrackedKeys ?? DEFAULT_MANAGEMENT_RATE_LIMIT_MAX_TRACKED_KEYS,
    "maxTrackedKeys",
  );
  const now = options.now ?? Date.now;
  const keyGenerator: (req: Request) => string | null =
    options.keyGenerator ?? userKey;

  if (options.enabled === false) {
    const disabled: ManagementRateLimitMiddleware = (_req, _res, next) => {
      next();
    };
    disabled.store = null;
    return disabled;
  }

  const store = createFixedWindowStore({
    windowMs,
    maxRequests,
    maxTrackedKeys,
    now,
  });

  const middleware: ManagementRateLimitMiddleware = (req, res, next) => {
    const key = keyGenerator(req);

    if (key === null) {
      next();
      return;
    }

    const decision = store.consume(key);

    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));
    res.setHeader("RateLimit-Reset", String(decision.resetSeconds));

    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));

      if (req.method.toUpperCase() === "HEAD") {
        res.status(429).end();
        return;
      }

      res.status(429).json({
        error: "Too Many Requests",
        message: MANAGEMENT_RATE_LIMIT_MESSAGE,
      });
      return;
    }

    next();
  };

  middleware.store = store;
  return middleware;
}
