import { validateClientIpSigningSecret } from "./auth/client-ip-signature.js";
import {
  DEFAULT_LOG_LEVEL,
  INVALID_LOG_LEVEL_MESSAGE,
  isLogLevel,
  type LogLevel,
} from "./logging/logger.js";

const DEFAULT_PORT = 3001;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const DIGITS_ONLY_REGEX = /^\d+$/;
const PORT_ERROR_MESSAGE = "PORT must be an integer between 1 and 65535";

export const DEFAULT_TRUST_PROXY_HOPS = 0;
export const MIN_TRUST_PROXY_HOPS = 0;
export const MAX_TRUST_PROXY_HOPS = 10;
const TRUST_PROXY_ERROR_MESSAGE =
  "TRUST_PROXY_HOPS must be an integer between 0 and 10";

export const DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS = 60_000;
export const MIN_MOCK_RATE_LIMIT_WINDOW_MS = 1_000;
export const MAX_MOCK_RATE_LIMIT_WINDOW_MS = 3_600_000;
const MOCK_RATE_LIMIT_WINDOW_ERROR_MESSAGE =
  "MOCK_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000";

export const DEFAULT_MOCK_RATE_LIMIT_MAX = 240;
export const MIN_MOCK_RATE_LIMIT_MAX = 1;
export const MAX_MOCK_RATE_LIMIT_MAX = 100_000;
const MOCK_RATE_LIMIT_MAX_ERROR_MESSAGE =
  "MOCK_RATE_LIMIT_MAX must be an integer between 1 and 100000";

export const DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS = 60_000;
export const MIN_MANAGEMENT_RATE_LIMIT_WINDOW_MS = 1_000;
export const MAX_MANAGEMENT_RATE_LIMIT_WINDOW_MS = 3_600_000;
const MANAGEMENT_RATE_LIMIT_WINDOW_ERROR_MESSAGE =
  "MANAGEMENT_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000";

export const DEFAULT_MANAGEMENT_RATE_LIMIT_MAX = 600;
export const MIN_MANAGEMENT_RATE_LIMIT_MAX = 1;
export const MAX_MANAGEMENT_RATE_LIMIT_MAX = 100_000;
const MANAGEMENT_RATE_LIMIT_MAX_ERROR_MESSAGE =
  "MANAGEMENT_RATE_LIMIT_MAX must be an integer between 1 and 100000";

export const DEFAULT_AUTH_TOKEN_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_AUTH_TOKEN_RATE_LIMIT_MAX = 1_200;
export const DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX = 1_200;
export const DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX = 600;

export type NodeEnv = "development" | "test" | "production";

export type TrustProxySetting = false | number;

const NODE_ENV_ERROR_MESSAGE =
  "NODE_ENV must be set to development, test, or production";

/**
 * Reads and validates the application environment mode.
 *
 * There is no implicit fallback: a missing, blank, or unknown value is a
 * startup error. This keeps signed client-IP enforcement from being disabled
 * silently when a deployment forgets `NODE_ENV`.
 */
export function getNodeEnv(env: NodeJS.ProcessEnv = process.env): NodeEnv {
  const raw = env.NODE_ENV;

  if (raw === undefined) {
    throw new Error(NODE_ENV_ERROR_MESSAGE);
  }

  if (
    raw !== "development" &&
    raw !== "test" &&
    raw !== "production"
  ) {
    throw new Error(NODE_ENV_ERROR_MESSAGE);
  }

  return raw;
}

/**
 * Applies the local development default without overriding an explicit value.
 *
 * This runs only from the development entry point. Production and tests must
 * set `NODE_ENV` explicitly.
 */
export function applyDevelopmentDefault(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.NODE_ENV === undefined) {
    env.NODE_ENV = "development";
  }
}

/**
 * Reads and validates the `LOG_LEVEL` environment variable.
 *
 * Defaults to `info` when the variable is omitted. Any other value than
 * `debug`, `info`, `warn`, or `error` fails startup validation. The error
 * message names the variable only and never echoes the supplied value.
 */
export function getLogLevel(env: NodeJS.ProcessEnv = process.env): LogLevel {
  const raw = env.LOG_LEVEL;

  if (raw === undefined) {
    return DEFAULT_LOG_LEVEL;
  }

  if (!isLogLevel(raw)) {
    throw new Error(INVALID_LOG_LEVEL_MESSAGE);
  }

  return raw;
}

export interface MockRateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface ManagementRateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface AuthProxyClientIpConfig {
  requireSignedProxyIp: boolean;
  secret?: string;
  previousSecret?: string;
}

function readBoundedIntEnv(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
  errorMessage: string,
): number {
  const raw = env[name];
  if (raw === undefined) {
    return defaultValue;
  }

  const trimmed = raw.trim();
  if (!DIGITS_ONLY_REGEX.test(trimmed)) {
    throw new Error(errorMessage);
  }

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < minValue || parsed > maxValue) {
    throw new Error(errorMessage);
  }

  return parsed;
}

/**
 * Reads and validates the `PORT` environment variable.
 *
 * Defaults to `3001` when `PORT` is omitted (`undefined`). Rejects blank,
 * non-numeric, negative, decimal, hexadecimal, scientific-notation, zero, and
 * out-of-range values before the database pool or HTTP server is initialized.
 */
export function getPort(env: NodeJS.ProcessEnv = process.env): number {
  return readBoundedIntEnv(
    env,
    "PORT",
    DEFAULT_PORT,
    MIN_PORT,
    MAX_PORT,
    PORT_ERROR_MESSAGE,
  );
}

/**
 * Reads and validates the `TRUST_PROXY_HOPS` environment variable.
 *
 * Defaults to `0` (disabling Express `trust proxy`) so forwarded headers from
 * untrusted callers are ignored in local development.
 */
export function getTrustProxyHops(
  env: NodeJS.ProcessEnv = process.env,
): number {
  return readBoundedIntEnv(
    env,
    "TRUST_PROXY_HOPS",
    DEFAULT_TRUST_PROXY_HOPS,
    MIN_TRUST_PROXY_HOPS,
    MAX_TRUST_PROXY_HOPS,
    TRUST_PROXY_ERROR_MESSAGE,
  );
}

/**
 * Converts a validated proxy hop count (`0..10`) to the corresponding Express
 * `trust proxy` setting (`false` for `0`, or the numeric hop count `1..10`).
 */
export function resolveTrustProxySetting(hops: number): TrustProxySetting {
  if (
    !Number.isInteger(hops) ||
    hops < MIN_TRUST_PROXY_HOPS ||
    hops > MAX_TRUST_PROXY_HOPS
  ) {
    throw new Error(TRUST_PROXY_ERROR_MESSAGE);
  }

  return hops === 0 ? false : hops;
}

/**
 * Reads and validates `/mock` rate-limiter configuration environment variables.
 *
 * Fails fast before database initialization when either variable is malformed
 * or outside its permitted range.
 */
export function getMockRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env,
): MockRateLimitConfig {
  const windowMs = readBoundedIntEnv(
    env,
    "MOCK_RATE_LIMIT_WINDOW_MS",
    DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS,
    MIN_MOCK_RATE_LIMIT_WINDOW_MS,
    MAX_MOCK_RATE_LIMIT_WINDOW_MS,
    MOCK_RATE_LIMIT_WINDOW_ERROR_MESSAGE,
  );

  const maxRequests = readBoundedIntEnv(
    env,
    "MOCK_RATE_LIMIT_MAX",
    DEFAULT_MOCK_RATE_LIMIT_MAX,
    MIN_MOCK_RATE_LIMIT_MAX,
    MAX_MOCK_RATE_LIMIT_MAX,
    MOCK_RATE_LIMIT_MAX_ERROR_MESSAGE,
  );

  return { windowMs, maxRequests };
}

/**
 * Reads and validates management rate-limiter configuration.
 *
 * Defaults to 600 requests per 60-second window per authenticated user. Both
 * values are validated before the database pool or HTTP server exists.
 */
export interface TokenExchangeRateLimitConfig {
  tokenEndpoint: { windowMs: number; maxRequests: number };
  client: { windowMs: number; maxRequests: number };
  user: { windowMs: number; maxRequests: number };
}

export function getManagementRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env,
): ManagementRateLimitConfig {
  const windowMs = readBoundedIntEnv(
    env,
    "MANAGEMENT_RATE_LIMIT_WINDOW_MS",
    DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
    MIN_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
    MAX_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
    MANAGEMENT_RATE_LIMIT_WINDOW_ERROR_MESSAGE,
  );

  const maxRequests = readBoundedIntEnv(
    env,
    "MANAGEMENT_RATE_LIMIT_MAX",
    DEFAULT_MANAGEMENT_RATE_LIMIT_MAX,
    MIN_MANAGEMENT_RATE_LIMIT_MAX,
    MAX_MANAGEMENT_RATE_LIMIT_MAX,
    MANAGEMENT_RATE_LIMIT_MAX_ERROR_MESSAGE,
  );

  return { windowMs, maxRequests };
}

export function getTokenExchangeRateLimitConfig(
  env: NodeJS.ProcessEnv = process.env,
): TokenExchangeRateLimitConfig {
  return {
    tokenEndpoint: {
      windowMs: readBoundedIntEnv(
        env,
        "AUTH_TOKEN_RATE_LIMIT_WINDOW_MS",
        DEFAULT_AUTH_TOKEN_RATE_LIMIT_WINDOW_MS,
        MIN_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        MAX_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        "AUTH_TOKEN_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000",
      ),
      maxRequests: readBoundedIntEnv(
        env,
        "AUTH_TOKEN_RATE_LIMIT_MAX",
        DEFAULT_AUTH_TOKEN_RATE_LIMIT_MAX,
        MIN_MANAGEMENT_RATE_LIMIT_MAX,
        MAX_MANAGEMENT_RATE_LIMIT_MAX,
        "AUTH_TOKEN_RATE_LIMIT_MAX must be an integer between 1 and 100000",
      ),
    },
    client: {
      windowMs: readBoundedIntEnv(
        env,
        "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS",
        DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS,
        MIN_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        MAX_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000",
      ),
      maxRequests: readBoundedIntEnv(
        env,
        "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX",
        DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX,
        MIN_MANAGEMENT_RATE_LIMIT_MAX,
        MAX_MANAGEMENT_RATE_LIMIT_MAX,
        "TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX must be an integer between 1 and 100000",
      ),
    },
    user: {
      windowMs: readBoundedIntEnv(
        env,
        "TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS",
        DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS,
        MIN_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        MAX_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
        "TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000",
      ),
      maxRequests: readBoundedIntEnv(
        env,
        "TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX",
        DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX,
        MIN_MANAGEMENT_RATE_LIMIT_MAX,
        MAX_MANAGEMENT_RATE_LIMIT_MAX,
        "TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX must be an integer between 1 and 100000",
      ),
    },
  };
}

/**
 * Reads and validates proxy client-IP HMAC secrets and strict production mode.
 *
 * In production, `AUTH_PROXY_CLIENT_IP_SECRET` is mandatory and must be at
 * least 32 UTF-8 bytes with no surrounding whitespace. In development and test
 * the secret may be omitted, but if present it is still validated.
 * `AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET` is optional for zero-downtime secret
 * rotation and validated whenever set.
 */
export function getAuthProxyClientIpConfig(
  env: NodeJS.ProcessEnv = process.env,
): AuthProxyClientIpConfig {
  const isProduction = getNodeEnv(env) === "production";
  const rawSecret = env.AUTH_PROXY_CLIENT_IP_SECRET;
  const rawPreviousSecret = env.AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET;

  let secret: string | undefined;
  if (isProduction || rawSecret !== undefined) {
    const check = validateClientIpSigningSecret(rawSecret);
    if (!check.ok) {
      throw new Error(
        isProduction
          ? "AUTH_PROXY_CLIENT_IP_SECRET must be set to at least 32 UTF-8 bytes with no leading or trailing whitespace in production"
          : "AUTH_PROXY_CLIENT_IP_SECRET must be at least 32 UTF-8 bytes with no leading or trailing whitespace",
      );
    }
    secret = check.secret;
  }

  let previousSecret: string | undefined;
  if (rawPreviousSecret !== undefined) {
    if (secret === undefined) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET requires AUTH_PROXY_CLIENT_IP_SECRET to be set",
      );
    }
    const prevCheck = validateClientIpSigningSecret(rawPreviousSecret);
    if (!prevCheck.ok) {
      throw new Error(
        "AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET must be at least 32 UTF-8 bytes with no leading or trailing whitespace",
      );
    }
    previousSecret = prevCheck.secret;
  }

  return {
    requireSignedProxyIp: isProduction,
    secret,
    previousSecret,
  };
}
