/**
 * Central redaction utilities for structured logging in `apps/mcp`.
 *
 * Never log Authorization headers, access tokens, JWTs, OAuth codes,
 * client secrets, cookies, query strings, or request/response bodies.
 */

export const REDACTED_VALUE = "[REDACTED]";
export const TRUNCATED_MARKER = "[truncated]";

const MAX_FIELD_STRING_LENGTH = 8_192;
const MAX_FIELD_DEPTH = 5;
const MAX_ARRAY_ITEMS = 50;

const SENSITIVE_KEY_FRAGMENTS = [
  "authorization",
  "cookie",
  "password",
  "passwd",
  "token",
  "secret",
  "apikey",
  "credential",
  "privatekey",
  "signature",
  "session",
  "oauthcode",
] as const;

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const URL_CREDENTIALS_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi;
const BEARER_TOKEN_PATTERN = /\bbearer\s+[A-Za-z0-9\-._~+/=]+/gi;
const BASIC_AUTH_PATTERN = /\bbasic\s+[A-Za-z0-9+/=]+/gi;
const JSON_WEB_TOKEN_PATTERN =
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;
const ASSIGNED_SECRET_PATTERN =
  /\b(password|passwd|pwd|token|secret|client_secret|code|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token|subject_token)[ \t]*[:=][ \t]*[^\s"&,;]+/gi;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (normalized.length === 0) {
    return false;
  }
  return SENSITIVE_KEY_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment),
  );
}

export function redactText(text: string): string {
  if (typeof text !== "string" || text.length === 0) {
    return "";
  }

  return text
    .replace(URL_CREDENTIALS_PATTERN, (_match, scheme: string) => {
      return `${scheme}${REDACTED_VALUE}@`;
    })
    .replace(BEARER_TOKEN_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(BASIC_AUTH_PATTERN, `Basic ${REDACTED_VALUE}`)
    .replace(JSON_WEB_TOKEN_PATTERN, REDACTED_VALUE)
    .replace(ASSIGNED_SECRET_PATTERN, (_match, name: string) => {
      return `${name}=${REDACTED_VALUE}`;
    });
}

function truncate(value: string): string {
  return value.length > MAX_FIELD_STRING_LENGTH
    ? `${value.slice(0, MAX_FIELD_STRING_LENGTH)}${TRUNCATED_MARKER}`
    : value;
}

export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (value === null) {
    return null;
  }

  switch (typeof value) {
    case "string":
      return truncate(redactText(value));
    case "number":
      return Number.isFinite(value) ? value : String(value);
    case "boolean":
      return value;
    case "bigint":
      return value.toString();
    case "undefined":
    case "function":
    case "symbol":
      return undefined;
    default:
      break;
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: truncate(redactText(value.message)),
    };
  }

  if (depth >= MAX_FIELD_DEPTH) {
    return TRUNCATED_MARKER;
  }

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => {
      const sanitized = sanitizeValue(item, depth + 1);
      return sanitized === undefined ? null : sanitized;
    });
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return undefined;
  }

  const result: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(key)) {
      continue;
    }
    if (isSensitiveKey(key)) {
      result[key] = REDACTED_VALUE;
      continue;
    }
    const sanitized = sanitizeValue(entry, depth + 1);
    if (sanitized !== undefined) {
      result[key] = sanitized;
    }
  }
  return result;
}

export function toSafeErrorName(error: unknown): string {
  if (error instanceof Error && error.name.length > 0) {
    return error.name;
  }
  return typeof error;
}

export function toSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return redactText(error.message);
  }
  if (typeof error === "string") {
    return redactText(error);
  }
  return "unknown error";
}
