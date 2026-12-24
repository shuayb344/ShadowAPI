export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "insufficient_scope"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "rate_limited"
  | "upstream_unavailable"
  | "network_error"
  | "timeout"
  | "malformed_response"
  | "configuration_error"
  | "unexpected_status";

const AUTHORIZATION_ERROR_CODES: ReadonlySet<ApiErrorCode> = new Set([
  "unauthorized",
  "forbidden",
  "insufficient_scope",
]);

const INFRASTRUCTURE_ERROR_CODES: ReadonlySet<ApiErrorCode> = new Set([
  "rate_limited",
  "upstream_unavailable",
  "network_error",
  "timeout",
]);

const MAX_SAFE_MESSAGE_LENGTH = 200;
const CREDENTIAL_PATTERN = /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/-]+=*/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

export interface ShadowApiErrorOptions {
  code: ApiErrorCode;
  message: string;
  status?: number;
  retryAfterSeconds?: number;
  requestId?: string;
  requiredScope?: string;
  oauthError?: string;
  cause?: unknown;
}

/**
 * Normalized, secret-safe error for MCP -> REST API and token-exchange operations.
 *
 * Explicitly distinguishes API authorization failures from transient
 * infrastructure failures and never exposes tokens, secrets, or raw bodies.
 */
export class ShadowApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;
  readonly retryAfterSeconds?: number;
  readonly requestId?: string;
  readonly requiredScope?: string;
  readonly oauthError?: string;

  constructor(options: ShadowApiErrorOptions) {
    super(sanitizeSafeText(options.message), { cause: options.cause });
    this.name = "ShadowApiError";
    this.code = options.code;
    this.status = options.status;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.requestId = options.requestId;
    this.requiredScope = options.requiredScope;
    this.oauthError = options.oauthError;
  }

  get isAuthorizationFailure(): boolean {
    return AUTHORIZATION_ERROR_CODES.has(this.code);
  }

  get isInfrastructureFailure(): boolean {
    return INFRASTRUCTURE_ERROR_CODES.has(this.code);
  }
}

export function isAuthorizationFailureError(error: unknown): boolean {
  return error instanceof ShadowApiError && error.isAuthorizationFailure;
}

export function isInfrastructureFailureError(error: unknown): boolean {
  return error instanceof ShadowApiError && error.isInfrastructureFailure;
}

/**
 * Redacts potential credentials or JWTs and bounds length so error messages
 * remain safe to surface to MCP clients and structured logs.
 */
export function sanitizeSafeText(value: string): string {
  const redacted = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(CREDENTIAL_PATTERN, "[REDACTED]")
    .replace(JWT_PATTERN, "[REDACTED_JWT]")
    .trim();

  if (redacted.length <= MAX_SAFE_MESSAGE_LENGTH) {
    return redacted;
  }
  return `${redacted.slice(0, MAX_SAFE_MESSAGE_LENGTH - 3)}...`;
}

/**
 * Parses an HTTP `Retry-After` header (integer seconds or HTTP-date) into
 * non-negative integer seconds.
 */
export function parseRetryAfterSeconds(
  headerValue: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (typeof headerValue !== "string") {
    return undefined;
  }

  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return undefined;
  }

  if (/^-?\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return seconds >= 0 && Number.isSafeInteger(seconds)
      ? seconds
      : undefined;
  }

  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) {
    return undefined;
  }

  return Math.max(0, Math.ceil((parsedMs - nowMs) / 1000));
}

function tryParseJsonRecord(
  bodyText: string | undefined,
): Record<string, unknown> | null {
  if (!bodyText || bodyText.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function readStringField(
  record: Record<string, unknown> | null,
  field: string,
): string | undefined {
  if (!record) {
    return undefined;
  }
  const value = record[field];
  return typeof value === "string" && value.trim().length > 0
    ? sanitizeSafeText(value)
    : undefined;
}

function extractInsufficientScope(
  wwwAuthenticate: string | null | undefined,
): string | undefined {
  if (!wwwAuthenticate) {
    return undefined;
  }
  if (!/error="insufficient_scope"/i.test(wwwAuthenticate)) {
    return undefined;
  }
  const scopeMatch = /scope="([^"]+)"/i.exec(wwwAuthenticate);
  return scopeMatch?.[1] ? sanitizeSafeText(scopeMatch[1]) : undefined;
}

export interface NormalizeHttpErrorParams {
  status: number;
  bodyText?: string;
  wwwAuthenticate?: string | null;
  retryAfter?: string | null;
  requestId?: string;
  nowMs?: number;
}

/**
 * Normalizes a non-2xx REST API response into a `ShadowApiError` without
 * exposing raw response bodies, credentials, or stack traces.
 */
export function normalizeApiHttpError(
  params: NormalizeHttpErrorParams,
): ShadowApiError {
  const { status, bodyText, wwwAuthenticate, retryAfter, requestId, nowMs } =
    params;
  const parsed = tryParseJsonRecord(bodyText);
  const bodyError = readStringField(parsed, "error");
  const bodyMessage =
    readStringField(parsed, "message") ??
    readStringField(parsed, "error_description");

  if (status === 400) {
    return new ShadowApiError({
      code: "bad_request",
      status,
      requestId,
      message: bodyMessage ?? "Invalid request parameters",
    });
  }

  if (status === 401) {
    return new ShadowApiError({
      code: "unauthorized",
      status,
      requestId,
      message: "API authentication failed",
    });
  }

  if (status === 403) {
    const scopeFromHeader = extractInsufficientScope(wwwAuthenticate);
    if (
      bodyError === "insufficient_scope" ||
      (wwwAuthenticate && /error="insufficient_scope"/i.test(wwwAuthenticate))
    ) {
      return new ShadowApiError({
        code: "insufficient_scope",
        status,
        requestId,
        requiredScope: scopeFromHeader,
        message: scopeFromHeader
          ? `Insufficient OAuth scope (required: ${scopeFromHeader})`
          : "Insufficient OAuth scope",
      });
    }

    return new ShadowApiError({
      code: "forbidden",
      status,
      requestId,
      message: "Access forbidden",
    });
  }

  if (status === 404) {
    return new ShadowApiError({
      code: "not_found",
      status,
      requestId,
      message: bodyMessage ?? "Resource not found",
    });
  }

  if (status === 409) {
    return new ShadowApiError({
      code: "conflict",
      status,
      requestId,
      message: bodyMessage ?? "Resource conflict",
    });
  }

  if (status === 413) {
    return new ShadowApiError({
      code: "payload_too_large",
      status,
      requestId,
      message: "Request payload exceeds size limit",
    });
  }

  if (status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfter, nowMs);
    return new ShadowApiError({
      code: "rate_limited",
      status,
      retryAfterSeconds,
      requestId,
      message:
        retryAfterSeconds !== undefined
          ? `API rate limit exceeded; retry after ${retryAfterSeconds}s`
          : "API rate limit exceeded",
    });
  }

  if (status >= 500 && status <= 599) {
    return new ShadowApiError({
      code: "upstream_unavailable",
      status,
      requestId,
      message: "API service temporarily unavailable",
    });
  }

  return new ShadowApiError({
    code: "unexpected_status",
    status,
    requestId,
    message: `Unexpected API response status ${status}`,
  });
}

/**
 * Classifies fetch/abort/timeout errors into `ShadowApiError` without leaking
 * underlying URLs, headers, or credentials.
 */
export function normalizeFetchFailure(
  error: unknown,
  requestId?: string,
): ShadowApiError {
  if (error instanceof ShadowApiError) {
    return error;
  }

  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  ) {
    return new ShadowApiError({
      code: "timeout",
      requestId,
      message: "Upstream request timed out",
    });
  }

  return new ShadowApiError({
    code: "network_error",
    requestId,
    message: "Upstream network request failed",
  });
}
