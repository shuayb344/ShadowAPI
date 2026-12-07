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

export type TrustProxySetting = false | number;

export interface MockRateLimitConfig {
  windowMs: number;
  maxRequests: number;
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
