import type { Request, RequestHandler } from "express";

import {
  DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
  DEFAULT_RATE_LIMIT_WINDOW_MS,
  type FixedWindowRateLimitStore,
  type RateLimitDecision,
  type RateLimitEntry,
  type RateLimitOptions,
} from "./rate-limit.types.js";

const CLEANUP_SCAN_LIMIT = 64;

export function assertPositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Creates a bounded, timer-free fixed-window counter store backed by a `Map`.
 *
 * Security / capacity trade-off:
 * When `maxTrackedKeys` is reached on a new key, up to `CLEANUP_SCAN_LIMIT`
 * oldest entries are checked for lazy expiration first; if the map remains full,
 * live entries are evicted in FIFO insertion order so memory cannot grow
 * unboundedly under extreme unique-IP churn within a single window.
 */
export function createFixedWindowStore(options: {
  windowMs: number;
  maxRequests: number;
  maxTrackedKeys: number;
  now: () => number;
}): FixedWindowRateLimitStore {
  const { windowMs, maxRequests, maxTrackedKeys, now } = options;
  const entries = new Map<string, RateLimitEntry>();

  function pruneAndEvictIfFull(currentTime: number): void {
    if (entries.size < maxTrackedKeys) {
      return;
    }

    let scanned = 0;
    for (const [candidateKey, candidateEntry] of entries) {
      if (scanned >= CLEANUP_SCAN_LIMIT) {
        break;
      }
      scanned += 1;
      if (candidateEntry.resetAtMs <= currentTime) {
        entries.delete(candidateKey);
      }
    }

    // FIFO eviction guarantees a hard upper bound even if all tracked IPs are active.
    while (entries.size >= maxTrackedKeys) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      entries.delete(oldestKey);
    }
  }

  function consume(key: string): RateLimitDecision {
    const currentTime = now();
    let existing = entries.get(key);

    if (existing !== undefined && existing.resetAtMs <= currentTime) {
      entries.delete(key);
      existing = undefined;
    }

    if (existing === undefined) {
      pruneAndEvictIfFull(currentTime);
      const resetAtMs = currentTime + windowMs;
      const entry: RateLimitEntry = { count: 1, resetAtMs };
      entries.set(key, entry);

      const resetSeconds = Math.max(
        0,
        Math.ceil((resetAtMs - currentTime) / 1_000),
      );

      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - 1),
        resetSeconds,
        retryAfterSeconds: Math.max(1, resetSeconds),
        resetAtMs,
        count: 1,
      };
    }

    const resetSeconds = Math.max(
      0,
      Math.ceil((existing.resetAtMs - currentTime) / 1_000),
    );

    if (existing.count >= maxRequests) {
      // Do not increment past maxRequests once a client has exceeded the window limit.
      return {
        allowed: false,
        limit: maxRequests,
        remaining: 0,
        resetSeconds,
        retryAfterSeconds: Math.max(1, resetSeconds),
        resetAtMs: existing.resetAtMs,
        count: existing.count,
      };
    }

    existing.count += 1;

    return {
      allowed: true,
      limit: maxRequests,
      remaining: Math.max(0, maxRequests - existing.count),
      resetSeconds,
      retryAfterSeconds: Math.max(1, resetSeconds),
      resetAtMs: existing.resetAtMs,
      count: existing.count,
    };
  }

  return {
    consume,
    size: () => entries.size,
    clear: () => entries.clear(),
  };
}

export interface RateLimitMiddleware extends RequestHandler {
  store: FixedWindowRateLimitStore | null;
}

function defaultKeyGenerator(req: Request): string {
  const ip = typeof req.ip === "string" ? req.ip.trim() : "";
  return ip.length > 0 ? ip : "unknown";
}

/**
 * Creates a dependency-free Express middleware enforcing per-IP fixed-window
 * HTTP rate limits ahead of body parsing and database work.
 *
 * Cross-origin note: Because `/mock` rate limiting executes before database
 * endpoint/CORS lookups, rate-limited (`429`) cross-origin requests—including
 * `OPTIONS` preflight floods—will not include endpoint-specific CORS headers.
 */
export function createMockRateLimiter(
  options: RateLimitOptions = {},
): RateLimitMiddleware {
  if (options.enabled === false) {
    const passthrough: RateLimitMiddleware = (_req, _res, next) => {
      next();
    };
    passthrough.store = null;
    return passthrough;
  }

  const windowMs = assertPositiveInteger(
    options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS,
    "windowMs",
  );
  const maxRequests = assertPositiveInteger(
    options.maxRequests ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS,
    "maxRequests",
  );
  const maxTrackedKeys = assertPositiveInteger(
    options.maxTrackedKeys ?? DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
    "maxTrackedKeys",
  );
  const now = options.now ?? Date.now;
  const keyGenerator = options.keyGenerator ?? defaultKeyGenerator;

  const store = createFixedWindowStore({
    windowMs,
    maxRequests,
    maxTrackedKeys,
    now,
  });

  const middleware: RateLimitMiddleware = (req, res, next) => {
    const decision = store.consume(keyGenerator(req));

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
        message: "Too many mock requests, please try again later",
      });
      return;
    }

    next();
  };

  middleware.store = store;
  return middleware;
}
