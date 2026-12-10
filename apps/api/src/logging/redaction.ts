/**
 * Central redaction utilities for structured logging.
 *
 * Two rules apply to every log record:
 *
 * 1. Structural redaction replaces the value of a sensitive key (for example
 *    `authorization`, `cookie`, `password`, `token`, `secret`, `apiKey`,
 *    `x-api-key`, `databaseUrl`) with `[REDACTED]` at any nesting depth.
 * 2. Text redaction scrubs credential shapes that appear inside free text, such
 *    as PostgreSQL connection URLs, bearer tokens, provider-style API keys, and
 *    JSON Web Tokens.
 *
 * This is a safety net, not permission to log sensitive data. Request and
 * response bodies, headers, cookies, query strings, API keys, and IP addresses
 * must not be logged in the first place. Text redaction is best-effort: it
 * recognizes the shapes listed below and cannot detect every possible secret
 * format.
 */

/** Marker written in place of a sensitive key or value. */
export const REDACTED_VALUE = "[REDACTED]";

/** Marker that ends a string which exceeded the maximum logged length. */
export const TRUNCATED_MARKER = "[truncated]";

/** Longest field string kept in a log record. */
const MAX_FIELD_STRING_LENGTH = 8_192;

/** Deepest object/array nesting copied into a log record. */
const MAX_FIELD_DEPTH = 5;

/** Most array items copied into a log record. */
const MAX_ARRAY_ITEMS = 50;

/**
 * Key fragments (lower-cased, punctuation removed) whose matching keys are
 * always redacted. Matching is by substring, so `access_token`, `db_password`,
 * `X-Api-Key`, and `DATABASE_URL` are all covered. Over-redacting a harmless
 * key is deliberate: a lost value is acceptable, a leaked secret is not.
 */
const SENSITIVE_KEY_FRAGMENTS = [
  "authorization",
  "cookie",
  "password",
  "passwd",
  "token",
  "secret",
  "apikey",
  "databaseurl",
  "connectionstring",
  "credential",
  "privatekey",
  "signature",
  "session",
  "otp",
] as const;

/** Keys that must never be copied from an untrusted object. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** PostgreSQL connection URLs, including their credentials and parameters. */
const POSTGRES_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s"'`<>(),;]+/gi;

/** Credentials embedded in any other URL authority (`scheme://user:pass@host`). */
const URL_CREDENTIALS_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi;

/** HTTP bearer credentials. */
const BEARER_TOKEN_PATTERN = /\bbearer\s+[A-Za-z0-9\-._~+/=]+/gi;

/** Provider-style API keys such as ShadowAPI `sh_live_` and `sk_live_` values. */
const PROVIDER_API_KEY_PATTERN = /\b(?:sh|sk)_(?:live|test)_[A-Za-z0-9_-]+/g;

/** JSON Web Tokens (three base64url segments that start with `eyJ`). */
const JSON_WEB_TOKEN_PATTERN =
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g;

/** `key=value` pairs whose key names a credential. */
const ASSIGNED_SECRET_PATTERN =
  /\b(password|passwd|pwd|token|secret|api[_-]?key|apikey|access[_-]?token|refresh[_-]?token)[ \t]*[:=][ \t]*[^\s"&,;]+/gi;

/**
 * Normalizes a key for fragment matching: lower-case, letters and digits only.
 */
function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Returns true when a key names a credential and its value must be hidden. */
export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);

  if (normalized.length === 0) {
    return false;
  }

  return SENSITIVE_KEY_FRAGMENTS.some((fragment) =>
    normalized.includes(fragment),
  );
}

/**
 * Scrubs credential shapes from free text. The input string is never mutated;
 * a new string is returned.
 */
export function redactText(text: string): string {
  if (typeof text !== "string" || text.length === 0) {
    return "";
  }

  return text
    .replace(POSTGRES_URL_PATTERN, `postgresql://${REDACTED_VALUE}`)
    .replace(URL_CREDENTIALS_PATTERN, (_match, scheme: string) => {
      return `${scheme}${REDACTED_VALUE}@`;
    })
    .replace(BEARER_TOKEN_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(PROVIDER_API_KEY_PATTERN, REDACTED_VALUE)
    .replace(JSON_WEB_TOKEN_PATTERN, REDACTED_VALUE)
    .replace(ASSIGNED_SECRET_PATTERN, (_match, name: string) => {
      return `${name}=${REDACTED_VALUE}`;
    });
}

/** Truncates a long string so one record stays bounded. */
function truncate(value: string): string {
  return value.length > MAX_FIELD_STRING_LENGTH
    ? `${value.slice(0, MAX_FIELD_STRING_LENGTH)}${TRUNCATED_MARKER}`
    : value;
}

/**
 * Converts one value into a log-safe copy.
 *
 * - Primitives are kept; strings and error messages go through `redactText`.
 * - Plain objects and arrays are copied, with sensitive keys redacted and a
 *   depth and item limit applied.
 * - `Error` instances become `{ name, message }` only. Stack traces are added
 *   explicitly by the caller that owns them.
 * - Functions, symbols, class instances (request objects, response objects,
 *   sockets, streams) are dropped. They must never be serialized blindly.
 */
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

  // Only plain objects are copied. Anything else is a class instance that the
  // logger must not serialize.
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

/**
 * Returns a redacted deep copy of an object. The input is never mutated.
 */
export function redactObject(value: unknown): unknown {
  return sanitizeValue(value);
}

/** Returns a log-safe error name for an unknown thrown value. */
export function toSafeErrorName(error: unknown): string {
  if (error instanceof Error && error.name.length > 0) {
    return error.name;
  }

  return typeof error;
}

/** Returns a redacted error message for an unknown thrown value. */
export function toSafeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return redactText(error.message);
  }

  if (typeof error === "string") {
    return redactText(error);
  }

  return "unknown error";
}

/** Returns a redacted, truncated stack trace when one is available. */
export function toSafeErrorStack(error: unknown): string | undefined {
  if (error instanceof Error && typeof error.stack === "string") {
    return truncate(redactText(error.stack));
  }

  return undefined;
}
