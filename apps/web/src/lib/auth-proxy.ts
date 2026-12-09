/**
 * Forwards `/api/auth/*` requests from the Next.js origin to the Express API.
 *
 * The browser only ever talks to the Next.js origin, so session cookies stay
 * first-party. This module contains the whole forwarding behavior so it can be
 * tested without a running Next.js server or Express API.
 */

import {
  canonicalizeIpAddress,
  signClientIpRequest,
  validateClientIpSigningSecret,
  type ClientIpSignatureHeaders,
} from "./client-ip-signature";
import { isProductionWebEnv } from "./env";

const API_BASE_URL_ENV = "API_BASE_URL";
const VERCEL_ENV = "VERCEL";
const CLIENT_IP_SECRET_ENV = "AUTH_PROXY_CLIENT_IP_SECRET";

const VERCEL_CLIENT_IP_HEADERS = [
  "x-vercel-forwarded-for",
  "x-real-ip",
  "x-forwarded-for",
] as const;

/** How long a single upstream authentication request may take before it is aborted. */
export const AUTH_PROXY_UPSTREAM_TIMEOUT_MS = 10_000;

/**
 * Upper bound on a buffered request body. Authentication payloads are tiny, so
 * this only rejects abuse; it matches the project-wide 64 KiB body limit.
 */
export const AUTH_PROXY_MAX_REQUEST_BODY_BYTES = 65_536;

/**
 * Request headers forwarded to Express. Anything not listed here (notably
 * `host`, `x-forwarded-*`, and arbitrary client headers) is dropped so the
 * browser cannot influence how Express is reached.
 */
const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "user-agent",
] as const;

/** Response headers returned to the browser. `set-cookie` is handled apart. */
const FORWARDED_RESPONSE_HEADERS = [
  "cache-control",
  "content-language",
  "content-type",
  "expires",
  "location",
  "pragma",
  "ratelimit-limit",
  "ratelimit-remaining",
  "ratelimit-reset",
  "retry-after",
  "vary",
] as const;

const FORWARDED_METHODS = new Set(["GET", "POST", "OPTIONS"]);

/**
 * Path segments are joined back into the upstream URL, so they are limited to
 * characters that cannot change the path structure (`/`, `\`, `%`, `..`).
 */
const SAFE_SEGMENT = /^[A-Za-z0-9._~!$&'()*+,;=:@-]+$/;

export type AuthProxyEnv = (name: string) => string | undefined;

export interface AuthProxyContext {
  params?: Promise<{ path?: string[] }> | { path?: string[] };
}

export type AuthProxyHandler = (
  request: Request,
  context?: AuthProxyContext,
) => Promise<Response>;

export interface AuthProxyOptions {
  /** Overrides the default upstream timeout. Intended for tests. */
  upstreamTimeoutMs?: number;
  /** Injectable clock function returning epoch milliseconds (default `Date.now`). */
  now?: () => number;
}

class AuthProxyConfigError extends Error {}

function resolveApiBaseUrl(rawValue: string | undefined): URL {
  const value = rawValue?.trim();

  if (!value) {
    throw new AuthProxyConfigError(`${API_BASE_URL_ENV} is not set`);
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AuthProxyConfigError(`${API_BASE_URL_ENV} must be a valid URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AuthProxyConfigError(
      `${API_BASE_URL_ENV} must use the http or https protocol`,
    );
  }

  if (url.username || url.password) {
    throw new AuthProxyConfigError(
      `${API_BASE_URL_ENV} must not contain credentials`,
    );
  }

  if (url.pathname !== "/" || url.search || url.hash) {
    throw new AuthProxyConfigError(
      `${API_BASE_URL_ENV} must be an origin without a path, query, or fragment`,
    );
  }

  return url;
}

function readPathSegments(
  context: AuthProxyContext | undefined,
): Promise<string[]> {
  const params = context?.params;
  if (!params) {
    return Promise.resolve([]);
  }

  return Promise.resolve(params).then((resolved) => resolved.path ?? []);
}

function buildUpstreamUrl(
  baseUrl: URL,
  segments: readonly string[],
  search: string,
): URL {
  for (const segment of segments) {
    if (
      segment === "." ||
      segment === ".." ||
      !SAFE_SEGMENT.test(segment)
    ) {
      throw new Error("invalid path segment");
    }
  }

  const url = new URL(baseUrl.href);
  const suffix = segments.join("/");
  url.pathname = suffix ? `/api/auth/${suffix}` : "/api/auth";
  url.search = search;
  return url;
}

/**
 * Resolves the single authoritative client IP from Vercel ingress headers.
 *
 * Checks `x-vercel-forwarded-for`, then `x-real-ip`, then `x-forwarded-for`.
 * If the highest-priority header present is blank, multi-value (comma-separated),
 * or not a valid canonicalizable IPv4/IPv6 address, returns `null` so the caller
 * fails closed rather than guessing from a lower-priority or multi-value header.
 */
function resolveVercelClientIp(request: Request): string | null {
  for (const headerName of VERCEL_CLIENT_IP_HEADERS) {
    const raw = request.headers.get(headerName);
    if (raw === null) {
      continue;
    }

    if (raw.includes(",")) {
      return null;
    }

    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return null;
    }

    return canonicalizeIpAddress(trimmed);
  }

  return null;
}

function buildUpstreamRequestHeaders(
  request: Request,
  signedClientIpHeaders?: ClientIpSignatureHeaders,
): Headers {
  const headers = new Headers();

  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  if (signedClientIpHeaders) {
    for (const [name, value] of Object.entries(signedClientIpHeaders)) {
      headers.set(name, value);
    }
  }

  return headers;
}

type RequestBodyReadResult =
  | { ok: true; body: ArrayBuffer | undefined }
  | { ok: false; reason: "too-large" | "read-failed" };

/**
 * Reads the incoming body with a hard byte budget instead of trusting the
 * declared `Content-Length`. The header is only used to reject obvious
 * oversize requests before any bytes are consumed.
 */
async function readRequestBody(request: Request): Promise<RequestBodyReadResult> {
  if (request.body === null) {
    return { ok: true, body: undefined };
  }

  const declaredLength = request.headers.get("content-length")?.trim();
  if (declaredLength && /^\d+$/.test(declaredLength)) {
    if (Number(declaredLength) > AUTH_PROXY_MAX_REQUEST_BODY_BYTES) {
      return { ok: false, reason: "too-large" };
    }
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }

      received += value.byteLength;
      if (received > AUTH_PROXY_MAX_REQUEST_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too-large" };
      }

      chunks.push(value);
    }
  } catch {
    // The client stream failed or the connection dropped mid-upload.
    await reader.cancel().catch(() => undefined);
    return { ok: false, reason: "read-failed" };
  }

  const body = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { ok: true, body: body.buffer };
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "cache-control": "no-store",
      "content-type": "application/json",
    },
  });
}

function buildProxyResponse(upstream: Response, body: ArrayBuffer | null) {
  const headers = new Headers();

  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  // Each cookie must stay a separate header; joining them with commas would
  // corrupt `Expires` attributes and merge distinct session cookies.
  for (const cookie of upstream.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }

  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-store");
  }

  const bodyless =
    upstream.status === 204 || upstream.status === 205 || upstream.status === 304;

  return new Response(bodyless ? null : body, {
    status: upstream.status,
    headers,
  });
}

/**
 * Creates the route handler. `readEnv` is injected so tests do not have to
 * mutate `process.env`, and the API base URL is read per request rather than at
 * import time so a missing value cannot break the production build.
 */
export function createAuthProxyHandler(
  readEnv: AuthProxyEnv = (name) => process.env[name],
  options: AuthProxyOptions = {},
): AuthProxyHandler {
  const upstreamTimeoutMs =
    options.upstreamTimeoutMs ?? AUTH_PROXY_UPSTREAM_TIMEOUT_MS;
  const now = options.now ?? Date.now;

  return async function handleAuthProxyRequest(request, context) {
    if (!FORWARDED_METHODS.has(request.method)) {
      return new Response(null, {
        status: 405,
        headers: {
          allow: [...FORWARDED_METHODS].join(", "),
          "cache-control": "no-store",
        },
      });
    }

    let isProduction: boolean;
    try {
      isProduction = isProductionWebEnv({
        NODE_ENV: readEnv("NODE_ENV"),
        VERCEL: readEnv(VERCEL_ENV),
      });
    } catch {
      console.error("auth proxy: NODE_ENV configuration is invalid");
      return errorResponse(500, "authentication proxy is not configured");
    }

    let baseUrl: URL;
    try {
      baseUrl = resolveApiBaseUrl(readEnv(API_BASE_URL_ENV));
    } catch (error) {
      if (error instanceof AuthProxyConfigError) {
        // Deliberately logs no value or URL fragment from the environment.
        console.error("auth proxy: API_BASE_URL is missing or invalid");
        return errorResponse(500, "authentication proxy is not configured");
      }
      throw error;
    }

    let signingSecret: string | undefined;
    if (isProduction) {
      if (baseUrl.protocol !== "https:") {
        console.error("auth proxy: API_BASE_URL must use https in production");
        return errorResponse(500, "authentication proxy is not configured");
      }

      const secretCheck = validateClientIpSigningSecret(
        readEnv(CLIENT_IP_SECRET_ENV),
      );
      if (!secretCheck.ok) {
        console.error(
          "auth proxy: AUTH_PROXY_CLIENT_IP_SECRET is missing or invalid",
        );
        return errorResponse(500, "authentication proxy is not configured");
      }
      signingSecret = secretCheck.secret;
    }

    let upstreamUrl: URL;
    try {
      const segments = await readPathSegments(context);
      upstreamUrl = buildUpstreamUrl(
        baseUrl,
        segments,
        new URL(request.url).search,
      );
    } catch {
      return errorResponse(400, "invalid authentication path");
    }

    let signedClientIpHeaders: ClientIpSignatureHeaders | undefined;
    if (isProduction) {
      const clientIp = resolveVercelClientIp(request);
      if (!clientIp) {
        console.error(
          "auth proxy: client IP header is missing or ambiguous",
        );
        return errorResponse(500, "authentication proxy could not verify client IP");
      }

      const signed = signClientIpRequest({
        ip: clientIp,
        method: request.method,
        pathname: upstreamUrl.pathname,
        secret: signingSecret!,
        nowMs: now(),
      });
      if (!signed.ok) {
        console.error("auth proxy: failed to sign client IP");
        return errorResponse(500, "authentication proxy is not configured");
      }
      signedClientIpHeaders = signed.headers;
    }

    const requestBody = await readRequestBody(request);
    if (!requestBody.ok) {
      return requestBody.reason === "too-large"
        ? errorResponse(413, "request body too large")
        : errorResponse(400, "invalid request body");
    }

    let upstream: Response | undefined;
    let responseBody: ArrayBuffer;

    try {
      upstream = await fetch(upstreamUrl, {
        method: request.method,
        headers: buildUpstreamRequestHeaders(request, signedClientIpHeaders),
        body: requestBody.body,
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(upstreamTimeoutMs),
      });

      // Read the body inside the same guard: the timeout signal stays armed
      // for the whole exchange, and a reset or truncated body must produce the
      // same generic failure instead of rejecting the route handler.
      responseBody = await upstream.arrayBuffer();
    } catch {
      await upstream?.body?.cancel().catch(() => undefined);
      // No upstream message, stack, or URL is surfaced or logged.
      console.error("auth proxy: upstream request failed");
      return errorResponse(502, "authentication service unavailable");
    }

    return buildProxyResponse(upstream, responseBody);
  };
}
