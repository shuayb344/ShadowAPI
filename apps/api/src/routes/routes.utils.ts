/**
 * Route-path normalization utility for ShadowAPI.
 *
 * Implements route-path normalization rules defined in ADR-019:
 * - Paths must begin with '/'.
 * - Remove trailing slashes except for root '/'.
 * - Collapse repeated internal slashes (e.g. '//users///profile' -> '/users/profile').
 * - Preserve case sensitivity ('/Users' differs from '/users').
 * - Strip query strings ('Query strings do not form part of route identity').
 * - Validate segment-by-segment percent-encoding:
 *   - Encoded slashes ('%2F' / '%2f') must not introduce new path segments or alter route boundaries.
 *   - Malformed percent-encoding (e.g. '%2', '%ZZ', incomplete UTF-8 bytes) is rejected.
 *   - Decoded control characters (ASCII 0x00–0x1F, 0x7F, including null bytes and newlines) are rejected.
 *   - Valid percent-encoded hex sequences are normalized to uppercase.
 */

export class RoutePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoutePathError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS_REGEX = /[\x00-\x1f\x7f]/;
const MALFORMED_PERCENT_REGEX = /%(?![0-9a-fA-F]{2})/;
const PERCENT_HEX_REPLACE_REGEX = /%([0-9a-fA-F]{2})/g;

/**
 * Normalizes a route path before database persistence and route matching.
 *
 * @param rawPath - Candidate route path string.
 * @returns Canonical normalized route path starting with '/'.
 * @throws RoutePathError if input is not a string, does not begin with '/',
 *         contains malformed percent-encoding, or contains control characters.
 */
export function normalizeRoutePath(rawPath: unknown): string {
  if (typeof rawPath !== "string") {
    throw new RoutePathError("Route path must be a string");
  }

  // Strip query string per ADR-019 ("Query strings do not form part of route identity")
  const queryIndex = rawPath.indexOf("?");
  const pathWithoutQuery = queryIndex !== -1 ? rawPath.slice(0, queryIndex) : rawPath;

  // Paths must begin with '/'
  if (!pathWithoutQuery.startsWith("/")) {
    throw new RoutePathError("Route path must begin with '/'");
  }

  // Check for raw literal control characters (ASCII 0x00–0x1F, 0x7F)
  if (CONTROL_CHARACTERS_REGEX.test(pathWithoutQuery)) {
    throw new RoutePathError("Route path contains control characters");
  }

  // Split into segments by literal '/'
  // Collapses repeated slashes and strips leading/trailing slashes
  const rawSegments = pathWithoutQuery.split("/");
  const segments = rawSegments.filter((seg) => seg.length > 0);

  // If there are no segments, it is the root path "/"
  if (segments.length === 0) {
    return "/";
  }

  const normalizedSegments: string[] = [];

  for (const seg of segments) {
    // 1. Check for malformed percent-encoding: '%' not followed by two hex digits
    if (MALFORMED_PERCENT_REGEX.test(seg)) {
      throw new RoutePathError("Malformed percent-encoding in route path");
    }

    // 2. Decode segment safely to check for UTF-8 validity and decoded control characters
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      throw new RoutePathError("Malformed percent-encoding in route path");
    }

    // Check for decoded control characters (ASCII 0x00–0x1F, 0x7F, including null bytes)
    if (CONTROL_CHARACTERS_REGEX.test(decoded)) {
      throw new RoutePathError("Route path contains control characters");
    }

    // 3. Normalize percent-encoded sequences to uppercase hex (e.g. %2f -> %2F)
    // Encoded slashes (%2F) remain percent-encoded so they never create new path segments
    const normalizedSeg = seg.replace(
      PERCENT_HEX_REPLACE_REGEX,
      (_, hex: string) => `%${hex.toUpperCase()}`,
    );

    normalizedSegments.push(normalizedSeg);
  }

  return `/${normalizedSegments.join("/")}`;
}
