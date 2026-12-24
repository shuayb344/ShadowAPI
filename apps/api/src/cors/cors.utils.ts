import type { CorsMatchResult } from "./cors.types.js";

/**
 * Canonicalizes and validates a CORS origin string.
 *
 * Requirements:
 * - Accepts valid HTTP and HTTPS origins.
 * - Accepts literal '*' as the only wildcard.
 * - Canonicalizes hostname/scheme casing and default ports (:80 for http, :443 for https) using URL.origin.
 * - Supports IPv4 and IPv6 bracketed origins.
 * - Rejects userinfo, empty userinfo (@), backslashes, paths, trailing slashes, query strings, fragments, control characters.
 * - Ensures equivalent origins canonicalize to the identical stored string.
 */
export function canonicalizeOrigin(rawInput: string): string {
  if (typeof rawInput !== "string") {
    throw new Error("Origin must be a string");
  }

  // Reject control characters (0x00-0x1F, 0x7F) including \r, \n, \t before any trimming
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1F\x7F]/.test(rawInput)) {
    throw new Error("Origin contains invalid control characters");
  }

  const trimmed = rawInput.trim();
  if (trimmed === "*") {
    return "*";
  }

  if (trimmed.length === 0) {
    throw new Error("Origin cannot be empty");
  }

  // Reject backslashes
  if (trimmed.includes("\\")) {
    throw new Error("Origin must not contain backslashes");
  }

  // Reject userinfo (including empty userinfo like @example.com)
  if (trimmed.includes("@")) {
    throw new Error("Origin must not contain userinfo");
  }

  // Reject query strings and fragments
  if (trimmed.includes("?") || trimmed.includes("#")) {
    throw new Error("Origin must not contain query strings or fragments");
  }

  // Reject trailing slash
  if (trimmed.endsWith("/")) {
    throw new Error("Origin must not contain a trailing slash or path");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Origin must be a valid URL or '*'");
  }

  // Scheme must be http: or https:
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Origin scheme must be http or https");
  }

  // Double check username / password from parsed URL
  if (parsed.username || parsed.password) {
    throw new Error("Origin must not contain userinfo");
  }

  // Double check search / hash
  if (parsed.search || parsed.hash) {
    throw new Error("Origin must not contain query strings or fragments");
  }

  // Reject any path beyond root origin
  if (parsed.pathname !== "" && parsed.pathname !== "/") {
    throw new Error("Origin must not contain a path");
  }

  if (parsed.port === "0") {
    throw new Error("Origin port cannot be 0");
  }

  const canonical = parsed.origin;
  if (!canonical || canonical === "null") {
    throw new Error("Origin could not be canonicalized");
  }

  return canonical;
}

/**
 * Attempts to canonicalize an origin, returning null if invalid rather than throwing.
 */
export function tryCanonicalizeOrigin(rawInput: string | undefined): string | null {
  if (!rawInput) return null;
  try {
    return canonicalizeOrigin(rawInput);
  } catch {
    return null;
  }
}

/**
 * Complete RFC 9110 HTTP header token character set:
 * token = 1*tchar
 * tchar = "!" / "#" / "$" / "%" / "&" / "'" / "*" / "+" / "-" / "." / "^" / "_" / "`" / "|" / "~" / DIGIT / ALPHA
 */
export const HTTP_TOKEN_REGEX = /^[a-zA-Z0-9!#$%&'*+\-.^_`|~]+$/;

/**
 * Validates whether a string is a single valid HTTP field-name token.
 */
export function isValidHttpHeaderToken(token: string): boolean {
  return typeof token === "string" && HTTP_TOKEN_REGEX.test(token);
}

/**
 * Parses and validates the Access-Control-Request-Headers request header.
 *
 * Rules:
 * - Returns [] if the header is absent, null, or empty string.
 * - Rejects empty tokens between commas, trailing/leading commas, or invalid characters by returning null.
 * - Reflects sanitized, trimmed valid header name tokens when valid.
 */
export function parseAndValidateAccessControlRequestHeaders(
  rawHeader: string | string[] | undefined,
): string[] | null {
  if (rawHeader === undefined || rawHeader === null) {
    return [];
  }

  const str = Array.isArray(rawHeader) ? rawHeader.join(",") : String(rawHeader);
  const trimmed = str.trim();
  if (trimmed.length === 0) {
    return [];
  }

  const parts = str.split(",");
  const validatedTokens: string[] = [];

  for (const part of parts) {
    const token = part.trim();
    if (!isValidHttpHeaderToken(token)) {
      return null;
    }
    validatedTokens.push(token);
  }

  return validatedTokens;
}

/**
 * Appends 'Origin' to the Vary header value.
 *
 * Rules:
 * - If no existing Vary, returns 'Origin'.
 * - If existing Vary contains '*', preserves '*' without appending 'Origin'.
 * - If existing Vary already includes 'Origin' (case-insensitive), returns existing value unchanged without duplicating.
 * - Otherwise, appends ', Origin' to existing tokens.
 */
export function appendVaryOrigin(
  existingVary: string | string[] | number | undefined | null,
): string {
  if (existingVary === undefined || existingVary === null || existingVary === "") {
    return "Origin";
  }

  const str = Array.isArray(existingVary)
    ? existingVary.join(", ")
    : String(existingVary);

  const tokens = str
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.includes("*")) {
    return str;
  }

  if (tokens.some((t) => t.toLowerCase() === "origin")) {
    return str;
  }

  return `${str}, Origin`;
}

/**
 * Merges a scenario's configured Vary header value with the existing response Vary header.
 *
 * Rules:
 * - If either current or scenario value contains '*', returns '*'.
 * - Preserves existing tokens (including 'Origin') and appends new distinct tokens from scenario.
 * - Deduplicates case-insensitively.
 */
export function mergeVaryHeaders(
  currentVary: string | string[] | number | undefined | null,
  scenarioVaryVal: string,
): string {
  const scenarioTokens = String(scenarioVaryVal ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  if (scenarioTokens.includes("*")) {
    return "*";
  }

  if (!currentVary) {
    return scenarioTokens.join(", ");
  }

  const currentStr = Array.isArray(currentVary)
    ? currentVary.join(", ")
    : String(currentVary);

  const currentTokens = currentStr
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  if (currentTokens.includes("*")) {
    return "*";
  }

  const seen = new Set(currentTokens.map((t) => t.toLowerCase()));
  const merged = [...currentTokens];

  for (const token of scenarioTokens) {
    if (!seen.has(token.toLowerCase())) {
      seen.add(token.toLowerCase());
      merged.push(token);
    }
  }

  return merged.join(", ");
}

/**
 * Matches an incoming Origin header against an endpoint's configured CORS rules.
 *
 * Rules:
 * - Exact canonical match takes precedence over wildcard '*'.
 * - Wildcard '*' fallback returns origin: '*' and allowCredentials: false.
 * - Malformed origins or unconfigured origins return null (fail closed).
 */
export function matchCorsOrigin(
  rules: Array<{ origin: string; allowCredentials: boolean }>,
  rawOriginHeader: string | undefined,
): CorsMatchResult | null {
  if (!rawOriginHeader) {
    return null;
  }

  const canonicalIncoming = tryCanonicalizeOrigin(rawOriginHeader);
  if (!canonicalIncoming) {
    return null;
  }

  // 1. Exact match takes precedence
  const exactMatch = rules.find((r) => r.origin === canonicalIncoming);
  if (exactMatch) {
    return {
      origin: exactMatch.origin,
      allowCredentials: exactMatch.allowCredentials,
    };
  }

  // 2. Wildcard fallback (never allows credentials)
  const wildcardMatch = rules.find((r) => r.origin === "*");
  if (wildcardMatch) {
    return {
      origin: "*",
      allowCredentials: false,
    };
  }

  return null;
}
