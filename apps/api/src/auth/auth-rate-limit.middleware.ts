import type { Request, RequestHandler } from "express";

import {
  VERIFIED_CLIENT_IP_HEADER,
  canonicalizeIpAddress,
} from "./client-ip-signature.js";
import {
  assertPositiveInteger,
  createFixedWindowStore,
} from "../rate-limit/rate-limit.middleware.js";
import {
  DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
  type FixedWindowRateLimitStore,
} from "../rate-limit/rate-limit.types.js";

export type AuthRateLimitCategory =
  | "signIn"
  | "signUp"
  | "sensitive"
  | "general";

export interface AuthRateLimitCategoryRule {
  windowMs: number;
  maxRequests: number;
}

export type AuthRateLimitPolicyMap = Record<
  AuthRateLimitCategory,
  AuthRateLimitCategoryRule
>;

export const DEFAULT_AUTH_RATE_LIMIT_RULES: Readonly<AuthRateLimitPolicyMap> = {
  signIn: { windowMs: 60_000, maxRequests: 15 },
  signUp: { windowMs: 300_000, maxRequests: 10 },
  sensitive: { windowMs: 300_000, maxRequests: 10 },
  general: { windowMs: 60_000, maxRequests: 120 },
};

export interface AuthRateLimitOptions {
  /**
   * Disables authentication rate limiting when set to `false` (intended only
   * for tests via `AppOptions`; never wired to an environment variable).
   */
  enabled?: boolean;
  /** Maximum distinct keys retained in memory per category store (default 10,000). */
  maxTrackedKeys?: number;
  /** Injectable clock function returning epoch milliseconds (default `Date.now`). */
  now?: () => number;
  /** Optional per-category rule overrides (for deterministic tests). */
  categories?: Partial<
    Record<AuthRateLimitCategory, Partial<AuthRateLimitCategoryRule>>
  >;
}

export interface AuthRateLimitMiddleware extends RequestHandler {
  stores: Record<AuthRateLimitCategory, FixedWindowRateLimitStore> | null;
}

const AUTH_MOUNT_PREFIX_REGEX = /^\/api\/auth(?=\/|$)/i;

const SIGN_IN_EXACT_PATHS = new Set([
  "/sign-in",
  "/sign-in/email",
  "/sign-in/social",
]);

const SIGN_UP_EXACT_PATHS = new Set(["/sign-up", "/sign-up/email"]);

const SENSITIVE_EXACT_PATHS = new Set([
  "/request-password-reset",
  "/reset-password",
  "/forget-password",
  "/send-verification-email",
  "/verify-email",
  "/change-password",
  "/change-email",
  "/delete-user",
  "/verify-password",
  "/link-social",
  "/unlink-account",
]);

function normalizeAuthSubpath(req: Request): string {
  const raw =
    typeof req.originalUrl === "string" && req.originalUrl.length > 0
      ? req.originalUrl
      : req.url || "/";
  const queryIndex = raw.indexOf("?");
  const pathname = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
  const withoutMount = pathname.replace(AUTH_MOUNT_PREFIX_REGEX, "");
  const collapsed = withoutMount.replace(/\/+/g, "/");
  const trimmedTrailing =
    collapsed.length > 1 && collapsed.endsWith("/")
      ? collapsed.slice(0, -1)
      : collapsed;
  return (trimmedTrailing || "/").toLowerCase();
}

/**
 * Classifies Better Auth requests into explicit rate-limit policy categories
 * using exact path and slash-delimited subpath matching.
 */
export function classifyAuthRequestCategory(
  req: Request,
): AuthRateLimitCategory {
  const subpath = normalizeAuthSubpath(req);

  if (
    SIGN_IN_EXACT_PATHS.has(subpath) ||
    subpath === "/callback" ||
    subpath.startsWith("/callback/")
  ) {
    return "signIn";
  }

  if (SIGN_UP_EXACT_PATHS.has(subpath)) {
    return "signUp";
  }

  if (
    SENSITIVE_EXACT_PATHS.has(subpath) ||
    subpath.startsWith("/reset-password/") ||
    subpath.startsWith("/forget-password/") ||
    subpath.startsWith("/delete-user/")
  ) {
    return "sensitive";
  }

  return "general";
}

function toRateLimitIpKey(canonicalIp: string): string {
  // IPv4 (including normalized IPv4-mapped IPv6) stays exact.
  if (canonicalIp.includes(".")) {
    return canonicalIp;
  }

  // Mask IPv6 to /64 strictly for rate-limit bucket keying; never alters request headers.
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

function resolveCategoryPolicies(
  overrides: AuthRateLimitOptions["categories"],
): AuthRateLimitPolicyMap {
  return {
    signIn: {
      windowMs: assertPositiveInteger(
        overrides?.signIn?.windowMs ?? DEFAULT_AUTH_RATE_LIMIT_RULES.signIn.windowMs,
        "authRateLimit.signIn.windowMs",
      ),
      maxRequests: assertPositiveInteger(
        overrides?.signIn?.maxRequests ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.signIn.maxRequests,
        "authRateLimit.signIn.maxRequests",
      ),
    },
    signUp: {
      windowMs: assertPositiveInteger(
        overrides?.signUp?.windowMs ?? DEFAULT_AUTH_RATE_LIMIT_RULES.signUp.windowMs,
        "authRateLimit.signUp.windowMs",
      ),
      maxRequests: assertPositiveInteger(
        overrides?.signUp?.maxRequests ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.signUp.maxRequests,
        "authRateLimit.signUp.maxRequests",
      ),
    },
    sensitive: {
      windowMs: assertPositiveInteger(
        overrides?.sensitive?.windowMs ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.sensitive.windowMs,
        "authRateLimit.sensitive.windowMs",
      ),
      maxRequests: assertPositiveInteger(
        overrides?.sensitive?.maxRequests ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.sensitive.maxRequests,
        "authRateLimit.sensitive.maxRequests",
      ),
    },
    general: {
      windowMs: assertPositiveInteger(
        overrides?.general?.windowMs ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.general.windowMs,
        "authRateLimit.general.windowMs",
      ),
      maxRequests: assertPositiveInteger(
        overrides?.general?.maxRequests ??
          DEFAULT_AUTH_RATE_LIMIT_RULES.general.maxRequests,
        "authRateLimit.general.maxRequests",
      ),
    },
  };
}

/**
 * Creates category-based Express rate-limiting middleware for `/api/auth/*`.
 *
 * Must run immediately after `createAuthClientIpMiddleware` and before Better Auth's
 * Node handler. Reuses Task 1A's bounded `createFixedWindowStore` per category
 * (lazy expiration + FIFO eviction cap) so categories maintain isolated counters.
 */
export function createAuthRateLimiter(
  options: AuthRateLimitOptions = {},
): AuthRateLimitMiddleware {
  if (options.enabled === false) {
    const passthrough: AuthRateLimitMiddleware = (_req, _res, next) => {
      next();
    };
    passthrough.stores = null;
    return passthrough;
  }

  const maxTrackedKeys = assertPositiveInteger(
    options.maxTrackedKeys ?? DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
    "maxTrackedKeys",
  );
  const now = options.now ?? Date.now;
  const policies = resolveCategoryPolicies(options.categories);

  const stores: Record<AuthRateLimitCategory, FixedWindowRateLimitStore> = {
    signIn: createFixedWindowStore({
      ...policies.signIn,
      maxTrackedKeys,
      now,
    }),
    signUp: createFixedWindowStore({
      ...policies.signUp,
      maxTrackedKeys,
      now,
    }),
    sensitive: createFixedWindowStore({
      ...policies.sensitive,
      maxTrackedKeys,
      now,
    }),
    general: createFixedWindowStore({
      ...policies.general,
      maxTrackedKeys,
      now,
    }),
  };

  const middleware: AuthRateLimitMiddleware = (req, res, next) => {
    const verifiedIp = readTrustedVerifiedIp(req);
    if (!verifiedIp) {
      res.setHeader("Cache-Control", "no-store");
      if (req.method.toUpperCase() === "HEAD") {
        res.status(403).end();
        return;
      }
      res.status(403).json({
        error: "Forbidden",
        message: "Client IP verification failed",
      });
      return;
    }

    if (req.method.toUpperCase() === "OPTIONS") {
      next();
      return;
    }

    const category = classifyAuthRequestCategory(req);
    const key = toRateLimitIpKey(verifiedIp);
    const decision = stores[category].consume(key);

    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));
    res.setHeader("RateLimit-Reset", String(decision.resetSeconds));

    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      res.setHeader("Cache-Control", "no-store");

      if (req.method.toUpperCase() === "HEAD") {
        res.status(429).end();
        return;
      }

      res.status(429).json({
        error: "Too Many Requests",
        message: "Too many authentication requests, please try again later",
      });
      return;
    }

    next();
  };

  middleware.stores = stores;
  return middleware;
}
