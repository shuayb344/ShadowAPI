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
