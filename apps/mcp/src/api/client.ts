import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { McpConfig } from "../config.js";
import {
  normalizeApiHttpError,
  normalizeFetchFailure,
  ShadowApiError,
} from "./errors.js";

export const DEFAULT_API_TIMEOUT_MS = 10_000;
export const DEFAULT_MCP_PAGE_LIMIT = 25;
export const MAX_MCP_PAGE_LIMIT = 100;
export const MAX_MCP_PAGE_OFFSET = 1_000_000;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export interface PaginationParams {
  limit?: number;
  offset?: number;
}

export interface ApiRequestOptions<TResponse = unknown> {
  /** HTTP method for the management API call. */
  method: HttpMethod;
  /** Relative API path starting with `/` (e.g. `/api/projects`). */
  path: string;
  /** Short-lived delegated API access token obtained from RFC 8693 exchange. */
  accessToken: string;
  /** Optional query parameters (`undefined` values are omitted). */
  query?: Record<string, string | number | boolean | undefined>;
  /** Optional JSON-serializable request body for `POST`/`PATCH`/`PUT`. */
  body?: unknown;
  /** Optional Zod schema to validate the parsed JSON response body. */
  responseSchema?: z.ZodType<TResponse>;
  /** Optional correlation ID propagated via `X-Request-Id`. */
  requestId?: string;
  /** Optional per-request timeout override in milliseconds. */
  timeoutMs?: number;
}

export interface ShadowApiClientOptions {
  /** Optional `fetch` override for unit testing. */
  fetchImpl?: typeof fetch;
  /** Default request timeout in milliseconds (defaults to 10,000 ms). */
  timeoutMs?: number;
}

/**
 * Validates and builds normalized pagination query parameters for MCP list
 * operations (default limit 25, max 100, max offset 1,000,000).
 */
export function buildPaginationQuery(params: PaginationParams = {}): {
  limit: number;
  offset: number;
} {
  const limit = params.limit ?? DEFAULT_MCP_PAGE_LIMIT;
  const offset = params.offset ?? 0;

  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_MCP_PAGE_LIMIT
  ) {
    throw new ShadowApiError({
      code: "bad_request",
      message: `Pagination limit must be an integer between 1 and ${MAX_MCP_PAGE_LIMIT}`,
    });
  }

  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > MAX_MCP_PAGE_OFFSET
  ) {
    throw new ShadowApiError({
      code: "bad_request",
      message: `Pagination offset must be an integer between 0 and ${MAX_MCP_PAGE_OFFSET}`,
    });
  }

  return { limit, offset };
}

function resolveRequestId(candidate: string | undefined): string {
  if (candidate && REQUEST_ID_PATTERN.test(candidate)) {
    return candidate;
  }
  return randomUUID();
}

function resolveResponseRequestId(
  headerValue: string | null,
  fallbackRequestId: string,
): string {
  if (headerValue && REQUEST_ID_PATTERN.test(headerValue)) {
    return headerValue;
  }
  return fallbackRequestId;
}

function buildApiUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  if (
    !path.startsWith("/") ||
    path.startsWith("//") ||
    path.includes("?") ||
    path.includes("#")
  ) {
    throw new ShadowApiError({
      code: "bad_request",
      message: "API request path must start with '/' without query or fragment",
    });
  }

  let baseOrigin: string;
  let url: URL;
  try {
    baseOrigin = new URL(baseUrl).origin;
    url = new URL(`${baseUrl}${path}`);
  } catch {
    throw new ShadowApiError({
      code: "configuration_error",
      message: "Invalid API base URL configuration",
    });
  }

  if (url.origin !== baseOrigin) {
    throw new ShadowApiError({
      code: "bad_request",
      message: "API request URL origin does not match configured base URL",
    });
  }

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

/**
 * Reusable REST client for `apps/mcp` -> `apps/api` management endpoints.
 *
 * Accepts only short-lived delegated API access tokens and enforces bounded
 * timeouts, `redirect: "error"`, `X-Request-Id` correlation, safe JSON parsing,
 * and normalized `ShadowApiError` failures.
 */
export class ShadowApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly defaultTimeoutMs: number;

  constructor(
    config: Pick<McpConfig, "apiBaseUrl">,
    options: ShadowApiClientOptions = {},
  ) {
    this.baseUrl = config.apiBaseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.defaultTimeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS;
  }

  async request<TResponse = unknown>(
    options: ApiRequestOptions<TResponse>,
  ): Promise<TResponse> {
    if (
      typeof options.accessToken !== "string" ||
      options.accessToken.length === 0 ||
      options.accessToken !== options.accessToken.trim() ||
      /\s/.test(options.accessToken)
    ) {
      throw new ShadowApiError({
        code: "unauthorized",
        message: "Valid delegated API access token is required",
      });
    }

    const requestId = resolveRequestId(options.requestId);
    const url = buildApiUrl(this.baseUrl, options.path, options.query);
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${options.accessToken}`,
      Accept: "application/json",
      "X-Request-Id": requestId,
    };

    let serializedBody: string | undefined;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(options.body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: options.method,
        headers,
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw normalizeFetchFailure(error, requestId);
    }

    const responseRequestId = resolveResponseRequestId(
      response.headers.get("x-request-id"),
      requestId,
    );

    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (error) {
      throw normalizeFetchFailure(error, responseRequestId);
    }

    if (!response.ok) {
      throw normalizeApiHttpError({
        status: response.status,
        bodyText,
        wwwAuthenticate: response.headers.get("www-authenticate"),
        retryAfter: response.headers.get("retry-after"),
        requestId: responseRequestId,
      });
    }

    if (response.status === 204 || bodyText.trim().length === 0) {
      if (options.responseSchema) {
        const emptyResult = options.responseSchema.safeParse(undefined);
        if (!emptyResult.success) {
          throw new ShadowApiError({
            code: "malformed_response",
            status: response.status,
            requestId: responseRequestId,
            message: "API returned an empty response body",
          });
        }
        return emptyResult.data;
      }
      return undefined as TResponse;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(bodyText);
    } catch {
      throw new ShadowApiError({
        code: "malformed_response",
        status: response.status,
        requestId: responseRequestId,
        message: "API returned malformed JSON",
      });
    }

    if (options.responseSchema) {
      const validated = options.responseSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new ShadowApiError({
          code: "malformed_response",
          status: response.status,
          requestId: responseRequestId,
          message: "API returned an unexpected response shape",
        });
      }
      return validated.data;
    }

    return parsedJson as TResponse;
  }

  get<TResponse = unknown>(
    path: string,
    accessToken: string,
    options?: Omit<
      ApiRequestOptions<TResponse>,
      "method" | "path" | "accessToken" | "body"
    >,
  ): Promise<TResponse> {
    return this.request<TResponse>({
      method: "GET",
      path,
      accessToken,
      ...options,
    });
  }

  post<TResponse = unknown>(
    path: string,
    accessToken: string,
    body: unknown,
    options?: Omit<
      ApiRequestOptions<TResponse>,
      "method" | "path" | "accessToken" | "body"
    >,
  ): Promise<TResponse> {
    return this.request<TResponse>({
      method: "POST",
      path,
      accessToken,
      body,
      ...options,
    });
  }

  patch<TResponse = unknown>(
    path: string,
    accessToken: string,
    body: unknown,
    options?: Omit<
      ApiRequestOptions<TResponse>,
      "method" | "path" | "accessToken" | "body"
    >,
  ): Promise<TResponse> {
    return this.request<TResponse>({
      method: "PATCH",
      path,
      accessToken,
      body,
      ...options,
    });
  }
}
