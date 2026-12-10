/**
 * Explicit Node.js HTTP server timeouts (ADR-027).
 *
 * These limit how long a client may take to send a complete request. They do
 * not limit response execution: a configured mock delay of up to 30 seconds
 * still completes normally, because the request has already been received.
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

/** Minimal shape needed from an `http.Server`; keeps the function testable. */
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
 *
 * `headersTimeout` above `requestTimeout` is rejected: Node documents the
 * request timeout as the outer bound, and a larger header timeout would let a
 * slow header phase outlive it.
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
