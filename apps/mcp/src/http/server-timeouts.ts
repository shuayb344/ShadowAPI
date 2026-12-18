/**
 * Explicit Node.js HTTP server timeouts for `apps/mcp`.
 *
 * Bounds request header and body receipt so slowloris or stalled sockets
 * cannot hold connections open indefinitely, while leaving comfortable room
 * for token exchange (5s) + API execution (10s).
 */

export const DEFAULT_HEADERS_TIMEOUT_MS = 10_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
export const DEFAULT_KEEP_ALIVE_TIMEOUT_MS = 5_000;

export interface HttpServerTimeoutSettings {
  headersTimeoutMs: number;
  requestTimeoutMs: number;
  keepAliveTimeoutMs: number;
}

export const DEFAULT_HTTP_SERVER_TIMEOUTS: HttpServerTimeoutSettings = {
  headersTimeoutMs: DEFAULT_HEADERS_TIMEOUT_MS,
  requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
  keepAliveTimeoutMs: DEFAULT_KEEP_ALIVE_TIMEOUT_MS,
};

export interface HttpTimeoutTarget {
  headersTimeout: number;
  requestTimeout: number;
  keepAliveTimeout: number;
}

function assertTimeout(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Applies validated timeouts to an HTTP server and returns the values used.
 */
export function applyHttpServerTimeouts(
  server: HttpTimeoutTarget,
  overrides: Partial<HttpServerTimeoutSettings> = {},
): HttpServerTimeoutSettings {
  const settings: HttpServerTimeoutSettings = {
    headersTimeoutMs: assertTimeout(
      overrides.headersTimeoutMs ?? DEFAULT_HTTP_SERVER_TIMEOUTS.headersTimeoutMs,
      "headersTimeoutMs",
    ),
    requestTimeoutMs: assertTimeout(
      overrides.requestTimeoutMs ?? DEFAULT_HTTP_SERVER_TIMEOUTS.requestTimeoutMs,
      "requestTimeoutMs",
    ),
    keepAliveTimeoutMs: assertTimeout(
      overrides.keepAliveTimeoutMs ?? DEFAULT_HTTP_SERVER_TIMEOUTS.keepAliveTimeoutMs,
      "keepAliveTimeoutMs",
    ),
  };

  if (settings.headersTimeoutMs > settings.requestTimeoutMs) {
    throw new Error("headersTimeoutMs must not exceed requestTimeoutMs");
  }

  server.headersTimeout = settings.headersTimeoutMs;
  server.requestTimeout = settings.requestTimeoutMs;
  server.keepAliveTimeout = settings.keepAliveTimeoutMs;

  return settings;
}
