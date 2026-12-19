/**
 * Pure helpers for constructing the public mock base URL for an endpoint.
 */

export interface MockBaseUrlResult {
  /** Complete URL when a valid API origin is available, otherwise `/mock/<publicId>`. */
  url: string;
  /** True only when `url` is a valid absolute http(s) URL safe for external links. */
  isAbsoluteHttpUrl: boolean;
}

/**
 * Validates and normalizes an API base URL into an origin string without a
 * trailing slash, path, query, fragment, or credentials.
 */
export function normalizeMockBaseOrigin(
  rawBaseUrl: string | null | undefined,
): string | null {
  const value = rawBaseUrl?.trim();
  if (!value) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  // Allow empty path or trailing slashes only (e.g. https://api.shadowapi.com/)
  if (parsed.pathname.replace(/\/+$/, "") !== "" || parsed.search || parsed.hash) {
    return null;
  }

  return parsed.origin;
}

/**
 * Builds the public mock base URL for an endpoint (`/mock/<publicId>`).
 * Route paths are appended to this base URL by callers.
 */
export function buildMockBaseUrl(
  apiBaseUrl: string | null | undefined,
  publicId: string,
): MockBaseUrlResult {
  const encodedPublicId = encodeURIComponent(publicId);
  const path = `/mock/${encodedPublicId}`;
  const origin = normalizeMockBaseOrigin(apiBaseUrl);

  if (!origin) {
    return {
      url: path,
      isAbsoluteHttpUrl: false,
    };
  }

  return {
    url: `${origin}${path}`,
    isAbsoluteHttpUrl: true,
  };
}
