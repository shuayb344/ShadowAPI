import type { Request } from "express";

export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 240;
export const DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS = 10_000;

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

export interface RateLimitOptions {
  /** Disables rate limiting completely when set to `false` (intended for tests). */
  enabled?: boolean;
  /** Fixed window length in milliseconds (default 60,000). */
  windowMs?: number;
  /** Maximum admitted requests per client key per window (default 240). */
  maxRequests?: number;
  /** Maximum distinct client keys kept in memory at once (default 10,000). */
  maxTrackedKeys?: number;
  /** Injectable clock function returning epoch milliseconds (default `Date.now`). */
  now?: () => number;
  /** Optional custom client key resolver (defaults to Express `req.ip`). */
  keyGenerator?: (req: Request) => string;
}

export interface FixedWindowRateLimitStore {
  consume: (key: string) => RateLimitDecision;
  size: () => number;
  clear: () => void;
}
