import {
  TEST_MOCK_SUPPORTED_METHODS,
  type SupportedHttpMethod,
} from "../../lib/api";

export const REQUEST_TESTER_DRAFT_STORAGE_PREFIX =
  "shadowapi.tester.draft.v1.";
export const REQUEST_TESTER_DRAFT_MAX_QUERY_ROWS = 100;
export const REQUEST_TESTER_DRAFT_MAX_HEADER_ROWS = 100;
export const REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH = 2_048;

export interface RequestTesterDraftKeyValue {
  key: string;
  value: string;
}

export interface RequestTesterDraft {
  endpointId: string;
  method: SupportedHttpMethod;
  path: string;
  queryParams: RequestTesterDraftKeyValue[];
  headers: RequestTesterDraftKeyValue[];
}

const SUPPORTED_METHOD_SET = new Set<string>(TEST_MOCK_SUPPORTED_METHODS);

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "x-api-key",
  "api-key",
  "cookie",
  "proxy-authorization",
]);

const SENSITIVE_HEADER_SUBSTRINGS = [
  "token",
  "secret",
  "password",
  "credential",
  "auth",
] as const;

const SENSITIVE_QUERY_PARAM_SUBSTRINGS = [
  "token",
  "secret",
  "password",
  "credential",
  "api_key",
  "apikey",
  "api-key",
  "auth",
  "session",
] as const;

/**
 * Returns `true` if a header name is sensitive and its value must not be
 * persisted in browser storage.
 */
export function isSensitiveHeaderName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (SENSITIVE_HEADER_NAMES.has(normalized)) {
    return true;
  }
  return SENSITIVE_HEADER_SUBSTRINGS.some((substring) =>
    normalized.includes(substring),
  );
}

/**
 * Returns `true` if a query parameter key is sensitive and its value must not
 * be persisted in browser storage.
 */
export function isSensitiveQueryParamName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return SENSITIVE_QUERY_PARAM_SUBSTRINGS.some((substring) =>
    normalized.includes(substring),
  );
}

function sanitizeDraftKeyValues(
  rows: readonly RequestTesterDraftKeyValue[],
  isSensitiveKey: (key: string) => boolean,
): RequestTesterDraftKeyValue[] {
  return rows.map((row) => ({
    key: row.key,
    value: isSensitiveKey(row.key) ? "" : row.value,
  }));
}

/**
 * Returns a copy of header rows with sensitive header values redacted to `""`
 * while preserving header names and non-sensitive header values.
 */
export function sanitizeDraftHeaders(
  headers: readonly RequestTesterDraftKeyValue[],
): RequestTesterDraftKeyValue[] {
  return sanitizeDraftKeyValues(headers, isSensitiveHeaderName);
}

/**
 * Returns a copy of query parameter rows with sensitive values redacted to `""`
 * while preserving parameter names and non-sensitive values.
 */
export function sanitizeDraftQueryParams(
  queryParams: readonly RequestTesterDraftKeyValue[],
): RequestTesterDraftKeyValue[] {
  return sanitizeDraftKeyValues(queryParams, isSensitiveQueryParamName);
}

/**
 * Builds the `sessionStorage` key for a project's Request Tester draft.
 */
export function getRequestTesterDraftKey(projectId: string): string {
  return `${REQUEST_TESTER_DRAFT_STORAGE_PREFIX}${projectId}`;
}

function getSessionStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseKeyValueRows(
  value: unknown,
  maxRows: number,
): RequestTesterDraftKeyValue[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const rows: RequestTesterDraftKeyValue[] = [];
  for (const item of value) {
    if (rows.length >= maxRows) {
      break;
    }
    if (!isPlainRecord(item)) {
      continue;
    }
    rows.push({
      key: typeof item.key === "string" ? item.key : "",
      value: typeof item.value === "string" ? item.value : "",
    });
  }
  return rows;
}

function normalizeDraft(record: Record<string, unknown>): RequestTesterDraft {
  const endpointId =
    typeof record.endpointId === "string" ? record.endpointId : "";
  const method: SupportedHttpMethod =
    typeof record.method === "string" && SUPPORTED_METHOD_SET.has(record.method)
      ? (record.method as SupportedHttpMethod)
      : "GET";
  const path =
    typeof record.path === "string"
      ? record.path.slice(0, REQUEST_TESTER_DRAFT_MAX_PATH_LENGTH)
      : "/";
  const queryParams = sanitizeDraftQueryParams(
    parseKeyValueRows(record.queryParams, REQUEST_TESTER_DRAFT_MAX_QUERY_ROWS),
  );
  const headers = sanitizeDraftHeaders(
    parseKeyValueRows(record.headers, REQUEST_TESTER_DRAFT_MAX_HEADER_ROWS),
  );

  return {
    endpointId,
    method,
    path,
    queryParams,
    headers,
  };
}

/**
 * Loads and validates a saved Request Tester draft for `projectId` from
 * `sessionStorage`. Returns `null` when unavailable, missing, or malformed.
 */
export function loadRequestTesterDraft(
  projectId: string,
): RequestTesterDraft | null {
  if (!projectId) {
    return null;
  }
  const storage = getSessionStorage();
  if (!storage) {
    return null;
  }

  let raw: string | null = null;
  try {
    raw = storage.getItem(getRequestTesterDraftKey(projectId));
  } catch {
    return null;
  }

  if (!raw) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!isPlainRecord(parsed)) {
    return null;
  }

  return normalizeDraft(parsed);
}

/**
 * Persists a Request Tester draft for `projectId` to `sessionStorage` with
 * sensitive header and query parameter values redacted, request bodies omitted,
 * and defensive size/row limits applied. Ignores storage exceptions gracefully.
 */
export function saveRequestTesterDraft(
  projectId: string,
  draft: RequestTesterDraft,
): void {
  if (!projectId) {
    return;
  }
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  const sanitized = normalizeDraft({
    endpointId: draft.endpointId,
    method: draft.method,
    path: draft.path,
    queryParams: draft.queryParams,
    headers: draft.headers,
  });

  try {
    storage.setItem(
      getRequestTesterDraftKey(projectId),
      JSON.stringify(sanitized),
    );
  } catch {
    // Ignore storage quota or security exceptions gracefully.
  }
}

/**
 * Removes the saved Request Tester draft for `projectId` from `sessionStorage`.
 */
export function clearRequestTesterDraft(projectId: string): void {
  if (!projectId) {
    return;
  }
  const storage = getSessionStorage();
  if (!storage) {
    return;
  }

  try {
    storage.removeItem(getRequestTesterDraftKey(projectId));
  } catch {
    // Ignore storage exceptions gracefully.
  }
}
