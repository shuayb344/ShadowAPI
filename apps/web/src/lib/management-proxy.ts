/**
 * Forwards `/api/projects/*` requests from the Next.js origin to the Express API.
 *
 * The browser only ever talks to the Next.js origin, keeping Better Auth session
 * cookies first-party and avoiding third-party cookie restrictions (ADR-004).
 * This module isolates the entire proxy forwarding behavior so it can be tested
 * deterministically without running Next.js or Express.
 */

const API_BASE_URL_ENV = "API_BASE_URL";

/** Upstream timeout for management operations (30 seconds). */
export const MANAGEMENT_PROXY_UPSTREAM_TIMEOUT_MS = 30_000;

/**
 * Maximum accepted request payload size (8 MiB).
 * Enforced on incoming request payloads (both Content-Length declared and chunked streams).
 */
export const MANAGEMENT_PROXY_MAX_REQUEST_BODY_BYTES = 8_388_608;

/**
 * Request headers forwarded to Express. Anything not listed here (notably
 * `host`, `x-forwarded-*`, and arbitrary client headers) is dropped to prevent
 * request smuggling, cache pollution, or host spoofing.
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

/**
 * Response headers returned to the browser. Hop-by-hop headers are excluded.
 * `set-cookie` is handled separately to preserve multiple cookies.
 */
const FORWARDED_RESPONSE_HEADERS = [
  "allow",
  "cache-control",
  "content-language",
  "content-type",
  "expires",
  "location",
  "pragma",
  "vary",
] as const;

const FORWARDED_METHODS = new Set([
  "GET",
  "POST",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const NO_BODY_METHODS = new Set(["GET", "HEAD"]);

/**
 * Path segments are joined into the upstream URL, so they are limited to
 * safe characters that cannot alter the path structure (`/`, `\`, `%`, `..`, `.`).
 */
const SAFE_SEGMENT = /^[A-Za-z0-9._~!$&'()*+,;=:@-]+$/;

export type ManagementProxyEnv = (name: string) => string | undefined;

export interface ManagementProxyContext {
  params?: Promise<{ path?: string[] }> | { path?: string[] };
}

export type ManagementProxyHandler = (
  request: Request,
  context?: ManagementProxyContext,
) => Promise<Response>;

export interface ManagementProxyOptions {
  /** Overrides the default upstream timeout. Intended for tests. */
  upstreamTimeoutMs?: number;
  /** Overrides the default max request body bytes. Intended for tests. */
  maxRequestBodyBytes?: number;
  /** Base path for upstream routing. Defaults to "/api/projects". */
  basePath?: string;
}

class ManagementProxyConfigError extends Error {}

function resolveApiBaseUrl(rawValue: string | undefined): URL {
  const value = rawValue?.trim();

  if (!value) {
    throw new ManagementProxyConfigError(`${API_BASE_URL_ENV} is not set`);
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ManagementProxyConfigError(`${API_BASE_URL_ENV} must be a valid URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ManagementProxyConfigError(
      `${API_BASE_URL_ENV} must use the http or https protocol`,
    );
  }

  if (url.username || url.password) {
    throw new ManagementProxyConfigError(
      `${API_BASE_URL_ENV} must not contain credentials`,
    );
  }

  if (url.pathname !== "/" || url.search || url.hash) {
    throw new ManagementProxyConfigError(
      `${API_BASE_URL_ENV} must be an origin without a path, query, or fragment`,
    );
  }

  return url;
}

async function readPathSegments(
  context: ManagementProxyContext | undefined,
): Promise<string[]> {
  const params = context?.params;
  if (!params) {
    return [];
  }

  const resolved = await Promise.resolve(params);
  return resolved.path ?? [];
}

function buildUpstreamUrl(
  baseUrl: URL,
  segments: readonly string[],
  search: string,
  basePath: string = "/api/projects",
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
  const normalizedBasePath = basePath.replace(/\/+$/, "");
  const suffix = segments.join("/");
  url.pathname = suffix ? `${normalizedBasePath}/${suffix}` : normalizedBasePath;
  url.search = search;
  return url;
}

function buildUpstreamRequestHeaders(request: Request): Headers {
  const headers = new Headers();

  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  return headers;
}

type RequestBodyReadResult =
  | { ok: true; body: ArrayBuffer | undefined }
  | { ok: false; reason: "too-large" | "read-failed" | "invalid-content-length" };

async function readRequestBody(
  request: Request,
  maxBytes: number,
): Promise<RequestBodyReadResult> {
  const declaredLength = request.headers.get("content-length")?.trim();
  if (declaredLength !== null && declaredLength !== undefined) {
    if (!/^\d+$/.test(declaredLength)) {
      return { ok: false, reason: "invalid-content-length" };
    }
    const parsedLength = Number(declaredLength);
    if (parsedLength > maxBytes) {
      return { ok: false, reason: "too-large" };
    }
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) {
      return { ok: false, reason: "invalid-content-length" };
    }
  }

  if (request.body === null) {
    return { ok: true, body: undefined };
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
      if (received > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: "too-large" };
      }

      chunks.push(value);
    }
  } catch {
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

function buildProxyResponseHeaders(upstream: Response): Headers {
  const headers = new Headers();

  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  for (const cookie of upstream.headers.getSetCookie()) {
    headers.append("set-cookie", cookie);
  }

  if (!headers.has("cache-control")) {
    headers.set("cache-control", "no-store");
  }

  return headers;
}

function isBodylessResponse(status: number, method: string): boolean {
  return (
    status === 204 ||
    status === 205 ||
    status === 304 ||
    method === "HEAD"
  );
}

export function createManagementProxyHandler(
  readEnv: ManagementProxyEnv = (name) => process.env[name],
  options: ManagementProxyOptions = {},
): ManagementProxyHandler {
  const upstreamTimeoutMs =
    options.upstreamTimeoutMs ?? MANAGEMENT_PROXY_UPSTREAM_TIMEOUT_MS;
  const maxRequestBodyBytes =
    options.maxRequestBodyBytes ?? MANAGEMENT_PROXY_MAX_REQUEST_BODY_BYTES;
  const basePath = options.basePath ?? "/api/projects";

  return async function handleManagementProxyRequest(request, context) {
    if (request.signal.aborted) {
      return new Response(null, {
        status: 499,
        headers: { "cache-control": "no-store" },
      });
    }

    if (!FORWARDED_METHODS.has(request.method)) {
      return new Response(null, {
        status: 405,
        headers: {
          allow: [...FORWARDED_METHODS].join(", "),
          "cache-control": "no-store",
        },
      });
    }

    let baseUrl: URL;
    try {
      baseUrl = resolveApiBaseUrl(readEnv(API_BASE_URL_ENV));
    } catch (error) {
      if (error instanceof ManagementProxyConfigError) {
        console.error("management proxy: API_BASE_URL is missing or invalid");
        return errorResponse(500, "management proxy is not configured");
      }
      throw error;
    }

    let upstreamUrl: URL;
    try {
      const segments = await readPathSegments(context);
      upstreamUrl = buildUpstreamUrl(
        baseUrl,
        segments,
        new URL(request.url).search,
        basePath,
      );
    } catch {
      return errorResponse(400, "invalid management path");
    }

    if (NO_BODY_METHODS.has(request.method)) {
      const declaredLength = request.headers.get("content-length")?.trim();
      if (declaredLength && declaredLength !== "0") {
        return errorResponse(400, `request body not allowed for ${request.method}`);
      }
      if (request.body !== null) {
        return errorResponse(400, `request body not allowed for ${request.method}`);
      }
    }

    const requestBody = await readRequestBody(request, maxRequestBodyBytes);

    if (request.signal.aborted) {
      return new Response(null, {
        status: 499,
        headers: { "cache-control": "no-store" },
      });
    }

    if (!requestBody.ok) {
      if (requestBody.reason === "too-large") {
        return errorResponse(413, "request body too large");
      }
      if (requestBody.reason === "invalid-content-length") {
        return errorResponse(400, "invalid content-length header");
      }
      return errorResponse(400, "invalid request body");
    }

    let upstream: Response;
    const timeoutSignal = AbortSignal.timeout(upstreamTimeoutMs);
    const combinedSignal = AbortSignal.any([request.signal, timeoutSignal]);

    try {
      upstream = await fetch(upstreamUrl, {
        method: request.method,
        headers: buildUpstreamRequestHeaders(request),
        body: NO_BODY_METHODS.has(request.method) ? undefined : requestBody.body,
        redirect: "manual",
        cache: "no-store",
        signal: combinedSignal,
      });
    } catch (error) {
      if (request.signal.aborted) {
        return new Response(null, {
          status: 499,
          headers: { "cache-control": "no-store" },
        });
      }

      if (
        timeoutSignal.aborted ||
        (error instanceof DOMException && error.name === "TimeoutError")
      ) {
        console.error("management proxy: upstream request timed out");
        return errorResponse(504, "management service timed out");
      }

      console.error("management proxy: upstream request failed");
      return errorResponse(502, "management service unavailable");
    }

    const responseHeaders = buildProxyResponseHeaders(upstream);

    if (isBodylessResponse(upstream.status, request.method)) {
      await upstream.body?.cancel().catch(() => undefined);
      return new Response(null, {
        status: upstream.status,
        headers: responseHeaders,
      });
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  };
}
