const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function normalizeHttpsOrigin(rawOrigin: string | undefined): string | null {
  if (!rawOrigin) {
    return null;
  }
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.protocol !== "https:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveFrontendOrigin(explicitOrigin?: string): string | null {
  const fromExplicit = normalizeHttpsOrigin(explicitOrigin);
  if (fromExplicit) {
    return fromExplicit;
  }

  const fromEnv = normalizeHttpsOrigin(
    typeof process !== "undefined"
      ? (process.env.NEXT_PUBLIC_APP_URL ??
          process.env.NEXT_PUBLIC_FRONTEND_URL)
      : undefined,
  );
  if (fromEnv) {
    return fromEnv;
  }

  if (typeof window !== "undefined") {
    return normalizeHttpsOrigin(window.location?.origin);
  }

  return null;
}

/**
 * Returns `true` when the browser query string contains Better Auth's signed
 * OAuth authorization parameters (`sig` and `ba_param`).
 */
export function hasSignedOAuthQuery(search: string): boolean {
  if (!search) {
    return false;
  }
  const params = new URLSearchParams(search);
  return params.has("sig") && params.getAll("ba_param").length > 0;
}

/**
 * Validates a redirect URL returned in a Better Auth response against a strict
 * allowlist before passing it to `window.location.assign()`:
 * - Same-origin relative paths (`/consent?...`), rejecting `//` and `\`
 * - HTTPS URLs targeting the configured ShadowAPI frontend origin
 * - HTTP URLs targeting loopback callback hosts (`localhost`, `127.0.0.1`, `[::1]`)
 */
export function getOAuthContinuationRedirectUrl(
  data: unknown,
  frontendOrigin?: string,
): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const record = data as { redirect?: unknown; url?: unknown };
  if (record.redirect !== true || typeof record.url !== "string") {
    return null;
  }

  const url = record.url;
  if (
    url.length === 0 ||
    url !== url.trim() ||
    CONTROL_CHAR_REGEX.test(url) ||
    url.includes("\\")
  ) {
    return null;
  }

  // Allow same-origin relative paths (e.g. `/consent?...`), but not `//...`.
  if (url.startsWith("/")) {
    return url.startsWith("//") ? null : url;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (parsed.protocol === "https:") {
    const allowedOrigin = resolveFrontendOrigin(frontendOrigin);
    return allowedOrigin !== null && parsed.origin === allowedOrigin
      ? url
      : null;
  }

  if (parsed.protocol === "http:") {
    return LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase()) ? url : null;
  }

  return null;
}

export type PostAuthRedirectResult =
  | { kind: "oauth"; url: string }
  | { kind: "dashboard" }
  | { kind: "missing_continuation" };

/**
 * Resolves the post-authentication navigation target strictly from Better
 * Auth's response payload and whether a signed OAuth query was present.
 */
export function resolvePostAuthRedirect(
  data: unknown,
  search: string,
  frontendOrigin?: string,
): PostAuthRedirectResult {
  const oauthUrl = getOAuthContinuationRedirectUrl(data, frontendOrigin);
  if (oauthUrl) {
    return { kind: "oauth", url: oauthUrl };
  }

  if (hasSignedOAuthQuery(search)) {
    return { kind: "missing_continuation" };
  }

  return { kind: "dashboard" };
}

/**
 * Preserves signed OAuth query parameters when switching between `/sign-in`
 * and `/sign-up`. Leaves normal navigation paths unchanged.
 */
export function buildAuthSwitchHref(basePath: string, search: string): string {
  if (!hasSignedOAuthQuery(search)) {
    return basePath;
  }
  return `${basePath}${search.startsWith("?") ? search : `?${search}`}`;
}
