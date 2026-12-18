import { isIP } from "node:net";
import type { Request, RequestHandler } from "express";

export const DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS = 10_000;
const CLEANUP_SCAN_LIMIT = 64;

export interface RateLimitEntry {
  count: number;
  resetAtMs: number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  retryAfterSeconds: number;
  resetAtMs: number;
  count: number;
}

export interface FixedWindowRateLimitStore {
  consume: (key: string) => RateLimitDecision;
  size: () => number;
  clear: () => void;
}

export interface RateLimitOptions {
  enabled?: boolean;
  windowMs?: number;
  maxRequests?: number;
  maxTrackedKeys?: number;
  now?: () => number;
  message?: string;
}

export interface RateLimitMiddleware extends RequestHandler {
  store: FixedWindowRateLimitStore | null;
}

function assertPositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Normalizes an IPv4, IPv4-mapped IPv6, or IPv6 address for rate-limit
 * bucketing. IPv6 addresses are masked to `/64` so a single `/64` allocation
 * cannot bypass IP rate limits by rotating interface identifiers.
 */
export function normalizeRateLimitIp(rawIp: string | undefined): string {
  const trimmed = typeof rawIp === "string" ? rawIp.trim() : "";
  if (trimmed.length === 0) {
    return "unknown";
  }

  const withoutZone = trimmed.split("%")[0] ?? trimmed;
  const ipVersion = isIP(withoutZone);
  if (ipVersion === 4) {
    return withoutZone;
  }

  if (ipVersion !== 6) {
    return "unknown";
  }

  const lower = withoutZone.toLowerCase();
  const [leftRaw, rightRaw] = lower.split("::");
  const left = leftRaw ? leftRaw.split(":") : [];
  const right = rightRaw ? rightRaw.split(":") : [];

  // Handle IPv4-mapped IPv6 (e.g. ::ffff:203.0.113.10)
  const lastRight = right[right.length - 1];
  if (lastRight && lastRight.includes(".") && isIP(lastRight) === 4) {
    const octets = lastRight.split(".").map((n) => Number.parseInt(n, 10));
    const high = ((octets[0]! << 8) | octets[1]!).toString(16);
    const low = ((octets[2]! << 8) | octets[3]!).toString(16);
    right.splice(right.length - 1, 1, high, low);
  }

  const missingZeros =
    rightRaw === undefined ? 0 : Math.max(0, 8 - (left.length + right.length));
  const expanded = [
    ...left,
    ...new Array<string>(missingZeros).fill("0"),
    ...right,
  ].map((hextet) => Number.parseInt(hextet || "0", 16).toString(16));

  // IPv4-mapped IPv6 (`0:0:0:0:0:ffff:w:x`) -> dotted IPv4
  if (
    expanded.length === 8 &&
    expanded[0] === "0" &&
    expanded[1] === "0" &&
    expanded[2] === "0" &&
    expanded[3] === "0" &&
    expanded[4] === "0" &&
    expanded[5] === "ffff"
  ) {
    const hi = Number.parseInt(expanded[6]!, 16);
    const lo = Number.parseInt(expanded[7]!, 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }

  return `${expanded.slice(0, 4).join(":")}::/64`;
}

/**
 * Creates a bounded, timer-free fixed-window counter store backed by a `Map`.
 * Uses lazy expiration and FIFO eviction at `maxTrackedKeys`.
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
      entries.set(key, { count: 1, resetAtMs });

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

function createRateLimiter(
  keyFn: (req: Request) => string | null,
  options: RateLimitOptions & { defaultMessage: string },
): RateLimitMiddleware {
  if (options.enabled === false) {
    const passthrough: RateLimitMiddleware = (_req, _res, next) => {
      next();
    };
    passthrough.store = null;
    return passthrough;
  }

  const windowMs = assertPositiveInteger(
    options.windowMs ?? 60_000,
    "rateLimit.windowMs",
  );
  const maxRequests = assertPositiveInteger(
    options.maxRequests ?? 120,
    "rateLimit.maxRequests",
  );
  const maxTrackedKeys = assertPositiveInteger(
    options.maxTrackedKeys ?? DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
    "rateLimit.maxTrackedKeys",
  );
  const now = options.now ?? Date.now;
  const message = options.message ?? options.defaultMessage;

  const store = createFixedWindowStore({
    windowMs,
    maxRequests,
    maxTrackedKeys,
    now,
  });

  const middleware: RateLimitMiddleware = (req, res, next) => {
    const key = keyFn(req);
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
        error: "too_many_requests",
        message,
      });
      return;
    }

    next();
  };

  middleware.store = store;
  return middleware;
}

/**
 * Pre-authentication IP fixed-window rate limiter.
 */
export function createIpRateLimiter(
  options: RateLimitOptions = {},
): RateLimitMiddleware {
  return createRateLimiter(
    (req) => `ip:${normalizeRateLimitIp(req.ip)}`,
    {
      ...options,
      defaultMessage: "Too many requests from this IP, please try again later",
    },
  );
}

/**
 * Post-authentication subject (`sub`) fixed-window rate limiter.
 * Must run after `requireBearerAuth` so `req.auth?.extra?.sub` is verified.
 */
export function createUserRateLimiter(
  options: RateLimitOptions = {},
): RateLimitMiddleware {
  return createRateLimiter(
    (req) => {
      const sub = req.auth?.extra?.sub;
      return typeof sub === "string" && sub.length > 0 ? `user:${sub}` : null;
    },
    {
      ...options,
      defaultMessage: "Too many requests for this user, please try again later",
    },
  );
}
