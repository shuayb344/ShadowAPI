import type { RequestOptions } from "./types";

export type QueryValue = string | number | boolean | undefined;
export type QueryParams = Record<string, QueryValue>;

export interface ApiRequestConfig extends RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
  body?: unknown;
  query?: QueryParams;
}

export interface ApiErrorOptions {
  message: string;
  status: number | null;
  errorType?: string;
  details?: unknown;
  isNetworkError?: boolean;
  cause?: unknown;
}

/**
 * Error thrown by the frontend API client for HTTP error responses
 * and network failures. Abort/cancellation errors are never wrapped.
 */
export class ApiError extends Error {
  readonly status: number | null;
  readonly errorType?: string;
  readonly details?: unknown;
  readonly isNetworkError: boolean;

  constructor(options: ApiErrorOptions) {
    super(options.message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ApiError";
    this.status = options.status;
    this.errorType = options.errorType;
    this.details = options.details;
    this.isNetworkError = options.isNetworkError ?? false;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function encodePathSegment(segment: string): string {
  return encodeURIComponent(segment);
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

function buildUrl(path: string, query?: QueryParams): string {
  if (!query) {
    return path;
  }

  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      searchParams.set(key, String(value));
    }
  }

  const queryString = searchParams.toString();
  if (!queryString) {
    return path;
  }

  return `${path}?${queryString}`;
}

interface ParsedErrorPayload {
  errorType?: string;
  message?: string;
  details?: unknown;
}

function parseErrorPayload(rawText: string, contentType: string | null): ParsedErrorPayload {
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
    const errorType = typeof record.error === "string" && record.error.trim()
      ? record.error
      : undefined;
    const message = typeof record.message === "string" && record.message.trim()
      ? record.message
      : undefined;

    return {
      errorType,
      message,
      details: record.details,
    };
  } catch {
    return {};
  }
}

async function createHttpError(
  response: Response,
  signal?: AbortSignal,
): Promise<ApiError> {
  const fallbackMessage =
    response.statusText || `Request failed with status ${response.status}`;

  let rawText = "";
  try {
    rawText = await response.text();
  } catch (error) {
    if (isAbortError(error, signal)) {
      throw error;
    }
    rawText = "";
  }

  const parsed = parseErrorPayload(rawText, response.headers.get("content-type"));

  return new ApiError({
    status: response.status,
    errorType: parsed.errorType,
    message: parsed.message ?? parsed.errorType ?? fallbackMessage,
    details: parsed.details,
    isNetworkError: false,
  });
}

async function executeRequest(
  path: string,
  config: ApiRequestConfig = {},
): Promise<Response> {
  const { method = "GET", body, query, signal } = config;
  const url = buildUrl(path, query);

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  let serializedBody: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: "same-origin",
      headers,
      body: serializedBody,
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

  if (!response.ok) {
    throw await createHttpError(response, signal);
  }

  return response;
}

/**
 * Executes a same-origin JSON API request and parses the response body.
 * Rejects HTTP 204 and empty response bodies with `ApiError`.
 */
export async function requestJson<T>(
  path: string,
  config?: ApiRequestConfig,
): Promise<T> {
  const response = await executeRequest(path, config);

  if (response.status === 204) {
    throw new ApiError({
      status: response.status,
      message: "Expected JSON response body, received HTTP 204 No Content",
      isNetworkError: false,
    });
  }

  const rawText = await response.text();
  if (!rawText.trim()) {
    throw new ApiError({
      status: response.status,
      message: "Expected JSON response body, received empty response",
      isNetworkError: false,
    });
  }

  try {
    return JSON.parse(rawText) as T;
  } catch (error) {
    throw new ApiError({
      status: response.status,
      message: "Received invalid JSON response from server",
      isNetworkError: false,
      cause: error,
    });
  }
}

export interface PaginationMetadata {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

/** Matches the API maximum page size (ADR-027). */
export const COLLECTION_PAGE_SIZE = 100;

/**
 * Safety bound for the all-pages loader. Creation caps keep every collection at
 * two pages or fewer, so this is only a guard against a malformed server.
 */
const MAX_COLLECTION_PAGES = 20;

function readPagination(payload: Record<string, unknown>): PaginationMetadata | null {
  const pagination = payload.pagination;
  if (typeof pagination !== "object" || pagination === null) {
    return null;
  }

  const record = pagination as Record<string, unknown>;
  const limit = record.limit;
  const offset = record.offset;
  const total = record.total;
  const hasMore = record.hasMore;

  if (
    typeof limit !== "number" ||
    typeof offset !== "number" ||
    typeof total !== "number" ||
    typeof hasMore !== "boolean"
  ) {
    return null;
  }

  return { limit, offset, total, hasMore };
}

/**
 * Loads every page of a paginated collection and returns the combined array.
 *
 * Callers keep their existing array contract, so the interface still shows the
 * complete collection instead of silently truncating at the first page. A
 * response without `pagination` (an older server) is treated as complete.
 */
export async function requestAllPages<T>(
  path: string,
  itemKey: string,
  options?: RequestOptions,
): Promise<T[]> {
  const items: T[] = [];
  let offset = 0;

  for (let page = 0; page < MAX_COLLECTION_PAGES; page += 1) {
    const data = await requestJson<Record<string, unknown>>(path, {
      ...options,
      query: { limit: COLLECTION_PAGE_SIZE, offset },
    });

    const pageItems = data[itemKey];
    if (!Array.isArray(pageItems)) {
      return items;
    }

    items.push(...(pageItems as T[]));

    const pagination = readPagination(data);
    if (pagination === null || !pagination.hasMore) {
      return items;
    }

    offset += pagination.limit > 0 ? pagination.limit : COLLECTION_PAGE_SIZE;
  }

  return items;
}

/**
 * Executes a same-origin API request expecting no response body (e.g. HTTP 204).
 */
export async function requestVoid(
  path: string,
  config?: ApiRequestConfig,
): Promise<void> {
  await executeRequest(path, config);
}
