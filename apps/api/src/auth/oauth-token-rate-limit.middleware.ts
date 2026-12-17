import type { Request, RequestHandler } from "express";

import {
  assertPositiveInteger,
  createFixedWindowStore,
} from "../rate-limit/rate-limit.middleware.js";
import {
  DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
  type FixedWindowRateLimitStore,
} from "../rate-limit/rate-limit.types.js";
import {
  VERIFIED_CLIENT_IP_HEADER,
  canonicalizeIpAddress,
} from "./client-ip-signature.js";

export const DEFAULT_OAUTH_TOKEN_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_OAUTH_TOKEN_RATE_LIMIT_MAX = 1_200;

export interface OAuthTokenRateLimitOptions {
  enabled?: boolean;
  windowMs?: number;
  maxRequests?: number;
  maxTrackedKeys?: number;
  now?: () => number;
}

export interface OAuthTokenRateLimitMiddleware extends RequestHandler {
  store: FixedWindowRateLimitStore | null;
}

function toRateLimitIpKey(canonicalIp: string): string {
  if (canonicalIp.includes(".")) {
    return canonicalIp;
  }

  const [leftRaw, rightRaw] = canonicalIp.split("::");
  const left = leftRaw ? leftRaw.split(":") : [];
  const right = rightRaw ? rightRaw.split(":") : [];
  const missingZeros =
    rightRaw === undefined ? 0 : 8 - (left.length + right.length);
  const expanded = [
    ...left,
    ...new Array<string>(Math.max(0, missingZeros)).fill("0"),
    ...right,
  ];
  return `${expanded.slice(0, 4).join(":")}::/64`;
}

function readTrustedVerifiedIp(req: Request): string | null {
  const raw = req.headers[VERIFIED_CLIENT_IP_HEADER];
  if (typeof raw !== "string" || raw.length === 0) {
    return null;
  }
  const canonical = canonicalizeIpAddress(raw);
  if (!canonical || canonical !== raw) {
    return null;
  }
  return canonical;
}

/**
 * Pre-authentication IP rate limiter dedicated to `POST /api/auth/oauth2/token`
 * (Layer A). Isolated from `authRateLimiter` so ordinary OAuth/auth endpoints
 * keep their stricter limits while token-exchange traffic is bounded per source IP.
 */
export function createOAuthTokenRateLimiter(
  options: OAuthTokenRateLimitOptions = {},
): OAuthTokenRateLimitMiddleware {
  if (options.enabled === false) {
    const passthrough: OAuthTokenRateLimitMiddleware = (_req, _res, next) => {
      next();
    };
    passthrough.store = null;
    return passthrough;
  }

  const windowMs = assertPositiveInteger(
    options.windowMs ?? DEFAULT_OAUTH_TOKEN_RATE_LIMIT_WINDOW_MS,
    "oauthTokenRateLimit.windowMs",
  );
  const maxRequests = assertPositiveInteger(
    options.maxRequests ?? DEFAULT_OAUTH_TOKEN_RATE_LIMIT_MAX,
    "oauthTokenRateLimit.maxRequests",
  );
  const maxTrackedKeys = assertPositiveInteger(
    options.maxTrackedKeys ?? DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
    "oauthTokenRateLimit.maxTrackedKeys",
  );
  const now = options.now ?? Date.now;

  const store = createFixedWindowStore({
    windowMs,
    maxRequests,
    maxTrackedKeys,
    now,
  });

  const middleware: OAuthTokenRateLimitMiddleware = (req, res, next) => {
    const verifiedIp = readTrustedVerifiedIp(req);
    if (!verifiedIp) {
      res.setHeader("Cache-Control", "no-store");
      res.status(403).json({
        error: "Forbidden",
        message: "Client IP verification failed",
      });
      return;
    }

    const key = toRateLimitIpKey(verifiedIp);
    const decision = store.consume(key);

    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));
    res.setHeader("RateLimit-Reset", String(decision.resetSeconds));

    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.setHeader("Cache-Control", "no-store");
      res.status(429).json({
        error: "Too Many Requests",
        message: "Too many token requests, please try again later",
      });
      return;
    }

    next();
  };

  middleware.store = store;
  return middleware;
}
