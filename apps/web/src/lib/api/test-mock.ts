import type {
  SupportedHttpMethod,
  TestMockExecutionResult,
} from "../test-runner";
import { ApiError } from "./client";
import type { RequestOptions, TestMockExecuteRequest } from "./types";

export const TEST_MOCK_DEFAULT_UPSTREAM_TIMEOUT_MS = 35_000;
export const TEST_MOCK_MAX_INCOMING_ENVELOPE_BYTES = 8_388_608; // 8 MiB
export const TEST_MOCK_MAX_REQUEST_BODY_BYTES = 1_048_576; // 1 MiB
export const TEST_MOCK_MAX_UPSTREAM_RESPONSE_BYTES = 2_097_152; // 2 MiB
export const TEST_MOCK_MAX_PATH_BYTES = 2_048; // 2 KiB
export const TEST_MOCK_MAX_HEADERS_COUNT = 50;
export const TEST_MOCK_MAX_HEADER_NAME_BYTES = 256;
export const TEST_MOCK_MAX_HEADER_VALUE_BYTES = 8_192;
export const TEST_MOCK_MAX_HEADERS_TOTAL_BYTES = 262_144; // 256 KiB
export const TEST_MOCK_MAX_QUERY_COUNT = 50;
export const TEST_MOCK_MAX_QUERY_KEY_BYTES = 256;
export const TEST_MOCK_MAX_QUERY_VALUES_PER_KEY = 50;
export const TEST_MOCK_MAX_QUERY_VALUE_BYTES = 4_096;
export const TEST_MOCK_MAX_QUERY_TOTAL_BYTES = 65_536; // 64 KiB

export const TEST_MOCK_SUPPORTED_METHODS: readonly SupportedHttpMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

export const TEST_MOCK_FORBIDDEN_HEADERS = new Set([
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

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEADER_NAME_REGEX = /^[A-Za-z0-9!#$%&'*+\-.^_`|~]+$/;
const HEADER_VALUE_SAFE_REGEX = /^[\t\x20-\x7E\x80-\xFF]*$/;
const CONTROL_CHARACTERS_REGEX = /[\x00-\x1f\x7f]/;
const MALFORMED_PERCENT_REGEX = /%(?![0-9a-fA-F]{2})/;

const utf8Encoder = new TextEncoder();

export function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length;
}

export interface TestMockKeyValueRow {
  key: string;
  value: string;
}

export interface BuildTestMockRequestInput {
  projectId: string;
  endpointId: string;
  path: string;
  method: SupportedHttpMethod;
  queryRows?: TestMockKeyValueRow[];
  headerRows?: TestMockKeyValueRow[];
  body?: string;
}

export interface BuildTestMockRequestResult {
  payload?: TestMockExecuteRequest;
  strippedForbiddenHeaders: string[];
  error?: string;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

function parseErrorBody(rawText: string, contentType: string | null): {
  errorType?: string;
  message?: string;
  details?: unknown;
} {
  if (!rawText.trim()) {
    return {};
  }

  const looksLikeJson =
    contentType !== null && contentType.toLowerCase().includes("application/json");
  if (!looksLikeJson) {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }

    const record = parsed as Record<string, unknown>;
    return {
      errorType:
        typeof record.error === "string" && record.error.trim()
          ? record.error
          : undefined,
      message:
        typeof record.message === "string" && record.message.trim()
          ? record.message
          : undefined,
      details: record.details,
    };
  } catch {
    return {};
  }
}

function isExecutionResult(value: unknown): value is TestMockExecutionResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.outcome === "string" &&
    (record.statusCode === null || typeof record.statusCode === "number") &&
    Array.isArray(record.headers) &&
    typeof record.durationMs === "number"
  );
}

/**
 * Executes a test request against the Next.js server-side runner at POST /api/test-mock.
 * Returns structured TestMockExecutionResult for HTTP 200 (including upstream 4xx/5xx mock errors)
 * and HTTP 499 (aborted responses), throws ApiError for 400/413/500/network errors,
 * and preserves browser AbortError.
 */
export async function executeTestMock(
  input: TestMockExecuteRequest,
  options?: RequestOptions,
): Promise<TestMockExecutionResult> {
  const signal = options?.signal;

  let response: Response;
  try {
    response = await fetch("/api/test-mock", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
      signal,
    });
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }

    const message =
      error instanceof Error && error.message
        ? error.message
        : "Network request failed";

    throw new ApiError({
      status: null,
      message,
      isNetworkError: true,
      cause: error,
    });
  }

  if (response.status === 200 || response.status === 499) {
    let rawText: string;
    try {
      rawText = await response.text();
    } catch (error) {
      if (isAbortError(error, signal)) {
        throw error;
      }
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Failed to read response stream";
      throw new ApiError({
        status: null,
        message,
        isNetworkError: true,
        cause: error,
      });
    }

    if (!rawText.trim()) {
      throw new ApiError({
        status: response.status,
        message: "Expected JSON response body, received empty response",
        isNetworkError: false,
      });
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      throw new ApiError({
        status: response.status,
        message: "Received invalid JSON response from server",
        isNetworkError: false,
        cause: error,
      });
    }

    if (!isExecutionResult(parsed)) {
      throw new ApiError({
        status: response.status,
        message: "Received unexpected test execution response format",
        isNetworkError: false,
      });
    }

    return parsed;
  }

  let errorText = "";
  try {
    errorText = await response.text();
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }
    errorText = "";
  }

  const fallbackMessage =
    response.statusText || `Request failed with status ${response.status}`;
  const parsedError = parseErrorBody(
    errorText,
    response.headers.get("content-type"),
  );

  throw new ApiError({
    status: response.status,
    errorType: parsedError.errorType,
    message: parsedError.message ?? parsedError.errorType ?? fallbackMessage,
    details: parsedError.details,
    isNetworkError: false,
  });
}

export function validateTestMockUuid(
  rawId: string,
  fieldName: string,
): {
  id?: string;
  error?: string;
} {
  const trimmed = rawId.trim();
  if (!UUID_REGEX.test(trimmed)) {
    return {
      error: `Invalid ${fieldName} format. Expected a valid UUID`,
    };
  }
  return { id: trimmed.toLowerCase() };
}

export function validateAndNormalizeTestMockPath(rawPath: string): {
  path?: string;
  error?: string;
} {
  if (utf8ByteLength(rawPath) > TEST_MOCK_MAX_PATH_BYTES) {
    return {
      error: `Path exceeds maximum allowed size of ${TEST_MOCK_MAX_PATH_BYTES} bytes`,
    };
  }

  if (rawPath.includes("?") || rawPath.includes("#")) {
    return {
      error:
        "Embedded query strings and fragments are not permitted in path; use the query property for query parameters",
    };
  }

  if (rawPath.includes("\\")) {
    return { error: "Backslashes are not permitted in path" };
  }

  const pathWithSlash = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;

  if (CONTROL_CHARACTERS_REGEX.test(pathWithSlash)) {
    return { error: "Path contains invalid control characters" };
  }

  const rawSegments = pathWithSlash.split("/").filter((s) => s.length > 0);
  if (rawSegments.length === 0) {
    return { path: "/" };
  }

  const normalizedSegments: string[] = [];

  for (const seg of rawSegments) {
    if (/%25/i.test(seg)) {
      return {
        error: "Encoded percent signs are not permitted in path segments",
      };
    }

    if (MALFORMED_PERCENT_REGEX.test(seg)) {
      return { error: "Malformed percent-encoding in path segment" };
    }

    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return { error: "Invalid percent-encoding in path segment" };
    }

    if (decoded === "." || decoded === "..") {
      return { error: "Path traversal segments are not permitted" };
    }

    if (decoded.includes("/") || decoded.includes("\\")) {
      return {
        error: "Encoded slashes and backslashes are not permitted in path segments",
      };
    }

    if (CONTROL_CHARACTERS_REGEX.test(decoded)) {
      return { error: "Control characters are not permitted in path segments" };
    }

    const normalizedSeg = seg.replace(
      /%([0-9a-fA-F]{2})/g,
      (_, hex: string) => `%${hex.toUpperCase()}`,
    );
    normalizedSegments.push(normalizedSeg);
  }

  return { path: `/${normalizedSegments.join("/")}` };
}

export function validateTestMockQueryRows(rows: TestMockKeyValueRow[]): {
  query?: Record<string, string | string[]>;
  error?: string;
} {
  if (rows.length === 0) {
    return {};
  }

  const grouped = new Map<string, string[]>();
  let totalBytes = 0;

  for (const row of rows) {
    if (row.key.length === 0) {
      return { error: "Query parameter keys must be non-empty strings" };
    }

    if (CONTROL_CHARACTERS_REGEX.test(row.key)) {
      return {
        error: `Query parameter key '${row.key}' contains invalid control characters`,
      };
    }

    const keyBytes = utf8ByteLength(row.key);
    if (keyBytes > TEST_MOCK_MAX_QUERY_KEY_BYTES) {
      return {
        error: `Query parameter key '${row.key}' exceeds ${TEST_MOCK_MAX_QUERY_KEY_BYTES} bytes`,
      };
    }

    if (CONTROL_CHARACTERS_REGEX.test(row.value)) {
      return {
        error: `Query parameter value for '${row.key}' contains invalid control characters`,
      };
    }

    const valueBytes = utf8ByteLength(row.value);
    if (valueBytes > TEST_MOCK_MAX_QUERY_VALUE_BYTES) {
      return {
        error: `Query parameter value for '${row.key}' exceeds ${TEST_MOCK_MAX_QUERY_VALUE_BYTES} bytes`,
      };
    }

    const existing = grouped.get(row.key);
    if (!existing && grouped.size >= TEST_MOCK_MAX_QUERY_COUNT) {
      return {
        error: `Query parameter count exceeds maximum limit of ${TEST_MOCK_MAX_QUERY_COUNT}`,
      };
    }

    const nextList = existing ? [...existing, row.value] : [row.value];
    if (nextList.length > TEST_MOCK_MAX_QUERY_VALUES_PER_KEY) {
      return {
        error: `Query key '${row.key}' exceeds maximum values limit of ${TEST_MOCK_MAX_QUERY_VALUES_PER_KEY}`,
      };
    }

    totalBytes += keyBytes + valueBytes;
    if (totalBytes > TEST_MOCK_MAX_QUERY_TOTAL_BYTES) {
      return {
        error: `Total query parameters size exceeds ${TEST_MOCK_MAX_QUERY_TOTAL_BYTES} bytes`,
      };
    }

    grouped.set(row.key, nextList);
  }

  const query: Record<string, string | string[]> = {};
  for (const [key, values] of grouped.entries()) {
    Object.defineProperty(query, key, {
      value: values.length === 1 ? values[0] : values,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return { query };
}

export function validateTestMockHeaderRows(rows: TestMockKeyValueRow[]): {
  headers?: Record<string, string>;
  strippedForbiddenHeaders: string[];
  error?: string;
} {
  if (rows.length > TEST_MOCK_MAX_HEADERS_COUNT) {
    return {
      strippedForbiddenHeaders: [],
      error: `Headers count exceeds maximum allowed limit of ${TEST_MOCK_MAX_HEADERS_COUNT}`,
    };
  }

  if (rows.length === 0) {
    return { strippedForbiddenHeaders: [] };
  }

  const headers: Record<string, string> = {};
  const strippedForbiddenHeaders: string[] = [];
  const seenNames = new Set<string>();
  let totalBytes = 0;

  for (const row of rows) {
    const lowerName = row.key.toLowerCase().trim();
    if (!HEADER_NAME_REGEX.test(lowerName)) {
      return {
        strippedForbiddenHeaders,
        error: `Invalid header name format: '${row.key}'`,
      };
    }

    const nameBytes = utf8ByteLength(lowerName);
    if (nameBytes > TEST_MOCK_MAX_HEADER_NAME_BYTES) {
      return {
        strippedForbiddenHeaders,
        error: `Header name exceeds ${TEST_MOCK_MAX_HEADER_NAME_BYTES} bytes: '${row.key}'`,
      };
    }

    if (TEST_MOCK_FORBIDDEN_HEADERS.has(lowerName)) {
      strippedForbiddenHeaders.push(lowerName);
      continue;
    }

    if (seenNames.has(lowerName)) {
      return {
        strippedForbiddenHeaders,
        error: `Duplicate header name (case-insensitive): '${row.key}'`,
      };
    }
    seenNames.add(lowerName);

    if (/[\r\n]/.test(row.value) || !HEADER_VALUE_SAFE_REGEX.test(row.value)) {
      return {
        strippedForbiddenHeaders,
        error: `Header value for '${row.key}' contains invalid characters or CR/LF`,
      };
    }

    const valueBytes = utf8ByteLength(row.value);
    if (valueBytes > TEST_MOCK_MAX_HEADER_VALUE_BYTES) {
      return {
        strippedForbiddenHeaders,
        error: `Header value for '${row.key}' exceeds ${TEST_MOCK_MAX_HEADER_VALUE_BYTES} bytes`,
      };
    }

    totalBytes += nameBytes + valueBytes;
    if (totalBytes > TEST_MOCK_MAX_HEADERS_TOTAL_BYTES) {
      return {
        strippedForbiddenHeaders,
        error: `Total headers size exceeds ${TEST_MOCK_MAX_HEADERS_TOTAL_BYTES} bytes`,
      };
    }

    Object.defineProperty(headers, lowerName, {
      value: row.value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }

  return {
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    strippedForbiddenHeaders,
  };
}

export function validateTestMockMethodAndBody(
  rawMethod: string,
  rawBody?: string | null,
): {
  method?: SupportedHttpMethod;
  body?: string;
  error?: string;
} {
  const upperMethod = rawMethod.toUpperCase().trim() as SupportedHttpMethod;
  if (!TEST_MOCK_SUPPORTED_METHODS.includes(upperMethod)) {
    return {
      error: `Unsupported HTTP method '${rawMethod}'. Supported methods: ${TEST_MOCK_SUPPORTED_METHODS.join(", ")}`,
    };
  }

  const isBodylessMethod = upperMethod === "GET" || upperMethod === "HEAD";

  if (rawBody !== undefined && rawBody !== null && rawBody !== "") {
    if (isBodylessMethod) {
      return {
        error: `Request body is not permitted for ${upperMethod} requests`,
      };
    }

    const bodyBytes = utf8ByteLength(rawBody);
    if (bodyBytes > TEST_MOCK_MAX_REQUEST_BODY_BYTES) {
      return {
        error: `Request body size (${bodyBytes} bytes) exceeds maximum allowed limit of ${TEST_MOCK_MAX_REQUEST_BODY_BYTES} bytes (1 MiB)`,
      };
    }

    return { method: upperMethod, body: rawBody };
  }

  return { method: upperMethod, body: undefined };
}

export function validateAndBuildTestMockRequest(
  input: BuildTestMockRequestInput,
): BuildTestMockRequestResult {
  const projectIdResult = validateTestMockUuid(input.projectId, "projectId");
  if (projectIdResult.error || !projectIdResult.id) {
    return {
      strippedForbiddenHeaders: [],
      error: projectIdResult.error ?? "Invalid projectId",
    };
  }

  const endpointIdResult = validateTestMockUuid(input.endpointId, "endpointId");
  if (endpointIdResult.error || !endpointIdResult.id) {
    return {
      strippedForbiddenHeaders: [],
      error: endpointIdResult.error ?? "Invalid endpointId",
    };
  }

  const pathResult = validateAndNormalizeTestMockPath(input.path);
  if (pathResult.error || !pathResult.path) {
    return {
      strippedForbiddenHeaders: [],
      error: pathResult.error ?? "Invalid request path",
    };
  }

  const methodAndBodyResult = validateTestMockMethodAndBody(
    input.method,
    input.body,
  );
  if (methodAndBodyResult.error || !methodAndBodyResult.method) {
    return {
      strippedForbiddenHeaders: [],
      error: methodAndBodyResult.error ?? "Invalid HTTP method or body",
    };
  }

  const queryResult = validateTestMockQueryRows(input.queryRows ?? []);
  if (queryResult.error) {
    return {
      strippedForbiddenHeaders: [],
      error: queryResult.error,
    };
  }

  const headerResult = validateTestMockHeaderRows(input.headerRows ?? []);
  if (headerResult.error) {
    return {
      strippedForbiddenHeaders: headerResult.strippedForbiddenHeaders,
      error: headerResult.error,
    };
  }

  const payload: TestMockExecuteRequest = {
    projectId: projectIdResult.id,
    endpointId: endpointIdResult.id,
    path: pathResult.path,
    method: methodAndBodyResult.method,
    ...(queryResult.query ? { query: queryResult.query } : {}),
    ...(headerResult.headers ? { headers: headerResult.headers } : {}),
    ...(methodAndBodyResult.body !== undefined
      ? { body: methodAndBodyResult.body }
      : {}),
  };

  if (
    utf8ByteLength(JSON.stringify(payload)) >
    TEST_MOCK_MAX_INCOMING_ENVELOPE_BYTES
  ) {
    return {
      strippedForbiddenHeaders: headerResult.strippedForbiddenHeaders,
      error: `Request envelope exceeds maximum allowed size of ${TEST_MOCK_MAX_INCOMING_ENVELOPE_BYTES} bytes (8 MiB)`,
    };
  }

  return {
    payload,
    strippedForbiddenHeaders: headerResult.strippedForbiddenHeaders,
  };
}
