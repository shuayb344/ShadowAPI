/**
 * Server-side test runner for executing requests against ShadowAPI mock endpoints.
 *
 * Requirements:
 * 1. Safe upstream URL construction preventing path traversal, double-encoding,
 *    and namespace escape.
 * 2. Streaming bounded request and response consumption.
 * 3. Strict method, header, query, and payload validation.
 * 4. Cancellation propagation from client to upstream.
 * 5. High-resolution duration measurement and transparent outcome categorization.
 */

export const DEFAULT_UPSTREAM_TIMEOUT_MS = 35_000;
export const MAX_INCOMING_ENVELOPE_BYTES = 8_388_608; // 8 MiB transport envelope
export const MAX_REQUEST_BODY_BYTES = 1_048_576; // 1 MiB decoded request body
export const MAX_UPSTREAM_RESPONSE_BYTES = 2_097_152; // 2 MiB response body
export const MAX_PATH_BYTES = 2_048; // 2 KiB path limit
export const MAX_HEADERS_COUNT = 50;
export const MAX_HEADER_NAME_BYTES = 256;
export const MAX_HEADER_VALUE_BYTES = 8_192;
export const MAX_HEADERS_TOTAL_BYTES = 262_144; // 256 KiB
export const MAX_QUERY_COUNT = 50;
export const MAX_QUERY_KEY_BYTES = 256;
export const MAX_QUERY_VALUE_BYTES = 4_096;
export const MAX_QUERY_TOTAL_BYTES = 65_536; // 64 KiB

export const SUPPORTED_HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export type SupportedHttpMethod = (typeof SUPPORTED_HTTP_METHODS)[number];

const FORBIDDEN_HEADERS = new Set([
  "cookie",
  "set-cookie",
  "host",
  "connection",
  "content-length",
  "transfer-encoding",
  "keep-alive",
  "upgrade",
  "proxy-authorization",
  "proxy-authenticate",
]);

const ENDPOINT_PUBLIC_ID_REGEX = /^ep_[A-Za-z0-9_-]{16,64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADER_NAME_REGEX = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;
const HEADER_VALUE_SAFE_REGEX = /^[\t\x20-\x7E\x80-\xFF]*$/;
const CONTROL_CHARACTERS_REGEX = /[\x00-\x1f\x7f]/;
const MALFORMED_PERCENT_REGEX = /%(?![0-9a-fA-F]{2})/;

export interface TestMockRequest {
  endpointPublicId: string;
  path: string;
  method: SupportedHttpMethod;
  query?: Record<string, string | string[]>;
  headers?: Record<string, string>;
  body?: string;
}

export type TestMockOutcome =
  | "success"
  | "http_error"
  | "response_too_large"
  | "connection_reset"
  | "timeout"
  | "aborted"
  | "network_error";

export interface TestMockResponseHeader {
  name: string;
  value: string;
}

export interface TestMockExecutionResult {
  outcome: TestMockOutcome;
  statusCode: number | null;
  statusText: string | null;
  headers: TestMockResponseHeader[];
  body: string | null;
  durationMs: number;
  error?: string;
}

export class TestRunnerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestRunnerConfigError";
  }
}

export class TestRunnerValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestRunnerValidationError";
  }
}

export class TestRunnerPayloadTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestRunnerPayloadTooLargeError";
  }
}

/**
 * Validates the API base URL origin.
 * Must be http or https, contain no credentials, and have an empty path.
 */
export function resolveApiBaseUrl(rawValue: string | undefined): URL {
  const value = rawValue?.trim();
  if (!value) {
    throw new TestRunnerConfigError("API_BASE_URL is not set");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TestRunnerConfigError("API_BASE_URL must be a valid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new TestRunnerConfigError("API_BASE_URL must use http or https protocol");
  }

  if (url.username || url.password) {
    throw new TestRunnerConfigError("API_BASE_URL must not contain credentials");
  }

  if (url.pathname !== "/" || url.search || url.hash) {
    throw new TestRunnerConfigError("API_BASE_URL must be an origin without path, query, or fragment");
  }

  return url;
}

/**
 * Validates and normalizes request path segments strictly against traversal,
 * nested percent-encoding, embedded queries/fragments, and control characters.
 */
export function validateAndNormalizePath(rawPath: unknown): string {
  if (typeof rawPath !== "string") {
    throw new TestRunnerValidationError("Path must be a string");
  }

  if (Buffer.byteLength(rawPath, "utf8") > MAX_PATH_BYTES) {
    throw new TestRunnerValidationError(`Path exceeds maximum allowed size of ${MAX_PATH_BYTES} bytes`);
  }

  // Reject literal ? and # in the path; query params must come from query property
  if (rawPath.includes("?") || rawPath.includes("#")) {
    throw new TestRunnerValidationError(
      "Embedded query strings and fragments are not permitted in path; use the query property for query parameters",
    );
  }

  // Reject backslashes
  if (rawPath.includes("\\")) {
    throw new TestRunnerValidationError("Backslashes are not permitted in path");
  }

  // Ensure leading slash
  const pathWithSlash = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;

  // Check literal control characters
  if (CONTROL_CHARACTERS_REGEX.test(pathWithSlash)) {
    throw new TestRunnerValidationError("Path contains invalid control characters");
  }

  const rawSegments = pathWithSlash.split("/").filter((s) => s.length > 0);
  if (rawSegments.length === 0) {
    return "/";
  }

  const normalizedSegments: string[] = [];

  for (const seg of rawSegments) {
    // 1. Reject encoded percent signs (%25) to prevent nested/double percent-encoding
    if (/%25/i.test(seg)) {
      throw new TestRunnerValidationError("Encoded percent signs are not permitted in path segments");
    }

    // 2. Reject malformed percent-encoding
    if (MALFORMED_PERCENT_REGEX.test(seg)) {
      throw new TestRunnerValidationError("Malformed percent-encoding in path segment");
    }

    // 3. Decode remaining segment exactly once
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      throw new TestRunnerValidationError("Invalid percent-encoding in path segment");
    }

    // 4. Reject traversal segments "." and ".."
    if (decoded === "." || decoded === "..") {
      throw new TestRunnerValidationError("Path traversal segments are not permitted");
    }

    // 5. Reject decoded slashes and backslashes
    if (decoded.includes("/") || decoded.includes("\\")) {
      throw new TestRunnerValidationError("Encoded slashes and backslashes are not permitted in path segments");
    }

    // 6. Reject decoded control characters
    if (CONTROL_CHARACTERS_REGEX.test(decoded)) {
      throw new TestRunnerValidationError("Control characters are not permitted in path segments");
    }

    // Normalize percent-encoded sequences to uppercase hex (e.g. %2a -> %2A)
    const normalizedSeg = seg.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => `%${hex.toUpperCase()}`);
    normalizedSegments.push(normalizedSeg);
  }

  return `/${normalizedSegments.join("/")}`;
}

/**
 * Validates request headers, excluding cookies, internal and hop-by-hop headers,
 * and checking entry and aggregate size limits.
 */
export function validateAndFilterHeaders(
  rawHeaders: unknown,
): Record<string, string> {
  if (rawHeaders === undefined || rawHeaders === null) {
    return {};
  }

  if (typeof rawHeaders !== "object" || Array.isArray(rawHeaders)) {
    throw new TestRunnerValidationError("Headers must be an object of key-value string pairs");
  }

  const entries = Object.entries(rawHeaders as Record<string, unknown>);
  if (entries.length > MAX_HEADERS_COUNT) {
    throw new TestRunnerValidationError(`Headers count exceeds maximum allowed limit of ${MAX_HEADERS_COUNT}`);
  }

  const result: Record<string, string> = {};
  let totalBytes = 0;

  for (const [name, val] of entries) {
    if (typeof name !== "string") {
      throw new TestRunnerValidationError("Header names must be strings");
    }

    const lowerName = name.toLowerCase().trim();
    if (!HEADER_NAME_REGEX.test(lowerName)) {
      throw new TestRunnerValidationError(`Invalid header name format: '${name}'`);
    }

    const nameBytes = Buffer.byteLength(lowerName, "utf8");
    if (nameBytes > MAX_HEADER_NAME_BYTES) {
      throw new TestRunnerValidationError(`Header name exceeds ${MAX_HEADER_NAME_BYTES} bytes: '${name}'`);
    }

    // Exclude cookies and hop-by-hop headers
    if (FORBIDDEN_HEADERS.has(lowerName)) {
      continue;
    }

    if (typeof val !== "string") {
      throw new TestRunnerValidationError(`Header value for '${name}' must be a string`);
    }

    // Reject CR, LF, and invalid control characters in header values
    if (/[\r\n]/.test(val) || !HEADER_VALUE_SAFE_REGEX.test(val)) {
      throw new TestRunnerValidationError(`Header value for '${name}' contains invalid characters or CR/LF`);
    }

    const valueBytes = Buffer.byteLength(val, "utf8");
    if (valueBytes > MAX_HEADER_VALUE_BYTES) {
      throw new TestRunnerValidationError(`Header value for '${name}' exceeds ${MAX_HEADER_VALUE_BYTES} bytes`);
    }

    totalBytes += nameBytes + valueBytes;
    if (totalBytes > MAX_HEADERS_TOTAL_BYTES) {
      throw new TestRunnerValidationError(`Total headers size exceeds ${MAX_HEADERS_TOTAL_BYTES} bytes`);
    }

    result[lowerName] = val;
  }

  return result;
}

/**
 * Validates query parameters and constructs URL search parameters.
 */
export function validateAndBuildQuery(
  rawQuery: unknown,
): URLSearchParams {
  const searchParams = new URLSearchParams();
  if (rawQuery === undefined || rawQuery === null) {
    return searchParams;
  }

  if (typeof rawQuery !== "object" || Array.isArray(rawQuery)) {
    throw new TestRunnerValidationError("Query must be an object of key-value pairs");
  }

  const entries = Object.entries(rawQuery as Record<string, unknown>);
  if (entries.length > MAX_QUERY_COUNT) {
    throw new TestRunnerValidationError(`Query parameter count exceeds maximum limit of ${MAX_QUERY_COUNT}`);
  }

  let totalBytes = 0;

  for (const [key, value] of entries) {
    if (typeof key !== "string" || key.length === 0) {
      throw new TestRunnerValidationError("Query parameter keys must be non-empty strings");
    }

    if (CONTROL_CHARACTERS_REGEX.test(key)) {
      throw new TestRunnerValidationError(`Query parameter key '${key}' contains invalid control characters`);
    }

    const keyBytes = Buffer.byteLength(key, "utf8");
    if (keyBytes > MAX_QUERY_KEY_BYTES) {
      throw new TestRunnerValidationError(`Query parameter key '${key}' exceeds ${MAX_QUERY_KEY_BYTES} bytes`);
    }

    const values = Array.isArray(value) ? value : [value];
    if (values.length > 50) {
      throw new TestRunnerValidationError(`Query key '${key}' exceeds maximum values limit of 50`);
    }

    for (const item of values) {
      if (typeof item !== "string") {
        throw new TestRunnerValidationError(`Query parameter value for '${key}' must be a string`);
      }

      if (CONTROL_CHARACTERS_REGEX.test(item)) {
        throw new TestRunnerValidationError(`Query parameter value for '${key}' contains invalid control characters`);
      }

      const itemBytes = Buffer.byteLength(item, "utf8");
      if (itemBytes > MAX_QUERY_VALUE_BYTES) {
        throw new TestRunnerValidationError(`Query parameter value for '${key}' exceeds ${MAX_QUERY_VALUE_BYTES} bytes`);
      }

      totalBytes += keyBytes + itemBytes;
      if (totalBytes > MAX_QUERY_TOTAL_BYTES) {
        throw new TestRunnerValidationError(`Total query parameters size exceeds ${MAX_QUERY_TOTAL_BYTES} bytes`);
      }

      searchParams.append(key, item);
    }
  }

  return searchParams;
}

/**
 * Validates request method and body compatibility.
 */
export function validateMethodAndBody(
  rawMethod: unknown,
  rawBody: unknown,
): { method: SupportedHttpMethod; body?: string } {
  if (typeof rawMethod !== "string") {
    throw new TestRunnerValidationError("HTTP method must be a string");
  }

  const upperMethod = rawMethod.toUpperCase().trim() as SupportedHttpMethod;
  if (!SUPPORTED_HTTP_METHODS.includes(upperMethod)) {
    throw new TestRunnerValidationError(
      `Unsupported HTTP method '${rawMethod}'. Supported methods: ${SUPPORTED_HTTP_METHODS.join(", ")}`,
    );
  }

  const isBodylessMethod = upperMethod === "GET" || upperMethod === "HEAD";

  if (rawBody !== undefined && rawBody !== null && rawBody !== "") {
    if (isBodylessMethod) {
      throw new TestRunnerValidationError(`Request body is not permitted for ${upperMethod} requests`);
    }

    if (typeof rawBody !== "string") {
      throw new TestRunnerValidationError("Request body must be a string");
    }

    const bodyBytes = Buffer.byteLength(rawBody, "utf8");
    if (bodyBytes > MAX_REQUEST_BODY_BYTES) {
      throw new TestRunnerPayloadTooLargeError(
        `Request body size (${bodyBytes} bytes) exceeds maximum allowed limit of ${MAX_REQUEST_BODY_BYTES} bytes (1 MiB)`,
      );
    }

    return { method: upperMethod, body: rawBody };
  }

  return { method: upperMethod, body: undefined };
}

/**
 * Validates that an identifier is a non-empty UUID string.
 */
export function validateUuid(rawId: unknown, fieldName: string): string {
  if (typeof rawId !== "string" || !UUID_REGEX.test(rawId.trim())) {
    throw new TestRunnerValidationError(`Invalid ${fieldName} format. Expected a valid UUID`);
  }

  return rawId.trim().toLowerCase();
}

export interface RawTestRequestPayload {
  path?: unknown;
  method?: unknown;
  query?: unknown;
  headers?: unknown;
  body?: unknown;
}

/**
 * Validates request execution fields without requiring an upstream call.
 */
export function validateTestRequestPayload(
  payload: RawTestRequestPayload,
): Omit<TestMockRequest, "endpointPublicId"> {
  const path = validateAndNormalizePath(payload.path);
  const { method, body } = validateMethodAndBody(payload.method, payload.body);
  const headers = validateAndFilterHeaders(payload.headers);
  const queryParams = validateAndBuildQuery(payload.query);

  const query: Record<string, string | string[]> = {};
  for (const key of new Set(queryParams.keys())) {
    const values = queryParams.getAll(key);
    Object.defineProperty(query, key, {
      value: values.length === 1 ? values[0] : values,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return {
    path,
    method,
    ...(queryParams.size > 0 ? { query } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(body !== undefined ? { body } : {}),
  };
}

/**
 * Validates the target endpoint public ID format.
 */
export function validateEndpointPublicId(rawPublicId: unknown): string {
  if (typeof rawPublicId !== "string" || !ENDPOINT_PUBLIC_ID_REGEX.test(rawPublicId.trim())) {
    throw new TestRunnerValidationError(
      "Invalid endpointPublicId format. Expected 'ep_' followed by 16-64 URL-safe characters",
    );
  }

  return rawPublicId.trim();
}

/**
 * Formats Fetch API response headers into a stable, sorted array.
 */
export function formatResponseHeaders(headers: Headers): TestMockResponseHeader[] {
  const result: TestMockResponseHeader[] = [];
  for (const [name, value] of headers.entries()) {
    result.push({ name, value });
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return result;
}

/**
 * Helper to identify connection reset / socket hangup errors across Node environments.
 */
export function isConnectionResetError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === "object") {
    const error = err as Record<string, unknown>;
    const cause = error.cause as Record<string, unknown> | undefined;

    const code = (error.code ?? cause?.code) as string | undefined;
    if (
      code === "ECONNRESET" ||
      code === "UND_ERR_SOCKET" ||
      code === "EPIPE"
    ) {
      return true;
    }

    const message = (
      String(error.message ?? "") +
      " " +
      String(cause?.message ?? "")
    ).toLowerCase();

    if (
      message.includes("econnreset") ||
      message.includes("other side closed") ||
      message.includes("socket hang up") ||
      message.includes("premature close") ||
      message.includes("socket closed")
    ) {
      return true;
    }
  }
  return false;
}

export interface TestRunnerOptions {
  request: TestMockRequest;
  apiBaseUrl?: string;
  upstreamTimeoutMs?: number;
  clientSignal?: AbortSignal;
  fetchFn?: typeof fetch;
}

/**
 * Executes a mock request against the upstream ShadowAPI mock engine.
 */
export async function executeTestRequest(
  options: TestRunnerOptions,
): Promise<TestMockExecutionResult> {
  const {
    request,
    apiBaseUrl = process.env.API_BASE_URL,
    upstreamTimeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
    clientSignal,
    fetchFn = fetch,
  } = options;

  const baseUrl = resolveApiBaseUrl(apiBaseUrl);

  const publicId = validateEndpointPublicId(request.endpointPublicId);
  const normalizedPath = validateAndNormalizePath(request.path);
  const { method, body } = validateMethodAndBody(request.method, request.body);
  const headers = validateAndFilterHeaders(request.headers);
  const searchParams = validateAndBuildQuery(request.query);

  // Construct safe upstream URL
  const upstreamUrl = new URL(baseUrl.origin);
  upstreamUrl.pathname = `/mock/${publicId}${normalizedPath === "/" ? "" : normalizedPath}`;
  searchParams.forEach((val, key) => {
    upstreamUrl.searchParams.append(key, val);
  });

  const startTime = performance.now();
  const getDuration = () => Math.max(0, Math.round(performance.now() - startTime));

  const abortController = new AbortController();
  let timedOut = false;
  let clientCancelled = false;

  const timer = setTimeout(() => {
    timedOut = true;
    abortController.abort(new Error("upstream_timeout"));
  }, upstreamTimeoutMs);

  if (clientSignal) {
    if (clientSignal.aborted) {
      clearTimeout(timer);
      return {
        outcome: "aborted",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs: getDuration(),
        error: "Request was cancelled",
      };
    }
    clientSignal.addEventListener(
      "abort",
      () => {
        clientCancelled = true;
        abortController.abort(new Error("client_cancelled"));
      },
      { once: true },
    );
  }

  let upstreamResponse: Response;

  try {
    upstreamResponse = await fetchFn(upstreamUrl.toString(), {
      method,
      headers,
      body,
      signal: abortController.signal,
      redirect: "manual",
      cache: "no-store",
    });
  } catch (fetchError: unknown) {
    clearTimeout(timer);
    const durationMs = getDuration();

    if (clientCancelled || clientSignal?.aborted) {
      return {
        outcome: "aborted",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs,
        error: "Request was cancelled by client",
      };
    }

    if (timedOut) {
      return {
        outcome: "timeout",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs,
        error: `Request timed out after ${upstreamTimeoutMs}ms`,
      };
    }

    if (isConnectionResetError(fetchError)) {
      return {
        outcome: "connection_reset",
        statusCode: null,
        statusText: null,
        headers: [],
        body: null,
        durationMs,
        error: "Connection was reset by the server before response headers were sent",
      };
    }

    return {
      outcome: "network_error",
      statusCode: null,
      statusText: null,
      headers: [],
      body: null,
      durationMs,
      error: fetchError instanceof Error ? fetchError.message : "Network error",
    };
  }

  // Upstream response headers received
  const responseHeaders = formatResponseHeaders(upstreamResponse.headers);

  // Check declared Content-Length
  const declaredLength = upstreamResponse.headers.get("content-length")?.trim();
  if (declaredLength && /^\d+$/.test(declaredLength)) {
    if (Number(declaredLength) > MAX_UPSTREAM_RESPONSE_BYTES) {
      clearTimeout(timer);
      await upstreamResponse.body?.cancel().catch(() => undefined);
      return {
        outcome: "response_too_large",
        statusCode: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
        body: null,
        durationMs: getDuration(),
        error: `Response body exceeded maximum allowed limit of ${MAX_UPSTREAM_RESPONSE_BYTES} bytes (2 MiB)`,
      };
    }
  }

  // Handle bodyless methods and status codes
  const isHead = method === "HEAD";
  const isBodyless =
    upstreamResponse.status === 204 ||
    upstreamResponse.status === 205 ||
    upstreamResponse.status === 304;

  if (isHead || isBodyless || upstreamResponse.body === null) {
    clearTimeout(timer);
    return {
      outcome: upstreamResponse.status >= 400 ? "http_error" : "success",
      statusCode: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
      body: null,
      durationMs: getDuration(),
    };
  }

  // Stream upstream response with 2 MiB ceiling
  const reader = upstreamResponse.body.getReader();
  let receivedBytes = 0;
  const chunks: Uint8Array[] = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      receivedBytes += value.byteLength;
      if (receivedBytes > MAX_UPSTREAM_RESPONSE_BYTES) {
        clearTimeout(timer);
        await reader.cancel().catch(() => undefined);
        return {
          outcome: "response_too_large",
          statusCode: upstreamResponse.status,
          statusText: upstreamResponse.statusText,
          headers: responseHeaders,
          body: null,
          durationMs: getDuration(),
          error: `Response body exceeded maximum allowed limit of ${MAX_UPSTREAM_RESPONSE_BYTES} bytes (2 MiB)`,
        };
      }
      chunks.push(value);
    }
  } catch (streamError: unknown) {
    clearTimeout(timer);
    const durationMs = getDuration();

    if (clientCancelled || clientSignal?.aborted) {
      return {
        outcome: "aborted",
        statusCode: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
        body: null,
        durationMs,
        error: "Request was cancelled by client while reading response body",
      };
    }

    if (timedOut) {
      return {
        outcome: "timeout",
        statusCode: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
        body: null,
        durationMs,
        error: `Request timed out after ${upstreamTimeoutMs}ms while reading response body`,
      };
    }

    if (isConnectionResetError(streamError)) {
      // Preserve received statusCode and headers when reset occurs mid-stream
      return {
        outcome: "connection_reset",
        statusCode: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
        body: null,
        durationMs,
        error: "Connection was reset by the server while reading response body",
      };
    }

    return {
      outcome: "network_error",
      statusCode: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
      body: null,
      durationMs,
      error: streamError instanceof Error ? streamError.message : "Error reading response body",
    };
  } finally {
    clearTimeout(timer);
  }

  // Combine chunks into UTF-8 string
  const combined = new Uint8Array(receivedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const bodyText = new TextDecoder("utf-8", { fatal: false }).decode(combined);
  const durationMs = getDuration();

  return {
    outcome: upstreamResponse.status >= 400 ? "http_error" : "success",
    statusCode: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
    body: bodyText,
    durationMs,
  };
}
