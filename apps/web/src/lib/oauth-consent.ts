const CONTROL_CHAR_REGEX = /[\u0000-\u001f\u007f]/;
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export const APPROVED_OAUTH_SCOPES = [
  "projects:read",
  "projects:write",
  "endpoints:read",
  "endpoints:write",
  "routes:read",
  "routes:write",
  "scenarios:read",
  "scenarios:write",
  "history:read",
] as const;

export type ApprovedOAuthScope = (typeof APPROVED_OAUTH_SCOPES)[number];

export interface OAuthScopeDescription {
  label: string;
  description: string;
}

export const OAUTH_SCOPE_DESCRIPTIONS: Record<
  ApprovedOAuthScope,
  OAuthScopeDescription
> = {
  "projects:read": {
    label: "Read projects",
    description: "View your projects and project usage quotas.",
  },
  "projects:write": {
    label: "Manage projects",
    description: "Create and update your projects.",
  },
  "endpoints:read": {
    label: "Read endpoints",
    description: "View mock endpoints and their configuration.",
  },
  "endpoints:write": {
    label: "Manage endpoints",
    description: "Create and update mock endpoints.",
  },
  "routes:read": {
    label: "Read routes",
    description: "View mock routes under your endpoints.",
  },
  "routes:write": {
    label: "Manage routes",
    description: "Create and update mock routes.",
  },
  "scenarios:read": {
    label: "Read scenarios",
    description: "View conditional and default response scenarios.",
  },
  "scenarios:write": {
    label: "Manage scenarios",
    description: "Create and update response scenarios.",
  },
  "history:read": {
    label: "Read request history",
    description: "Inspect captured mock request logs and history.",
  },
};

export interface OAuthScopeDisplay {
  scope: string;
  label: string;
  description: string;
  isApproved: boolean;
}

function isApprovedOAuthScope(scope: string): scope is ApprovedOAuthScope {
  return Object.hasOwn(OAUTH_SCOPE_DESCRIPTIONS, scope);
}

/**
 * Returns display metadata for an OAuth scope. Unknown scopes are flagged
 * explicitly with `isApproved: false` instead of receiving a misleading
 * description.
 */
export function getOAuthScopeDisplay(scope: string): OAuthScopeDisplay {
  if (isApprovedOAuthScope(scope)) {
    const info = OAUTH_SCOPE_DESCRIPTIONS[scope];
    return {
      scope,
      label: info.label,
      description: info.description,
      isApproved: true,
    };
  }

  return {
    scope,
    label: scope,
    description: "Unknown or unrecognized permission scope.",
    isApproved: false,
  };
}

function parseStrictHttpOrHttpsUrl(rawUrl: unknown): URL | null {
  if (typeof rawUrl !== "string") {
    return null;
  }

  if (
    rawUrl.length === 0 ||
    rawUrl !== rawUrl.trim() ||
    CONTROL_CHAR_REGEX.test(rawUrl) ||
    rawUrl.includes("\\")
  ) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (parsed.protocol === "https:") {
    return parsed;
  }

  if (
    parsed.protocol === "http:" &&
    LOOPBACK_HOSTNAMES.has(parsed.hostname.toLowerCase())
  ) {
    return parsed;
  }

  return null;
}

/**
 * Validates and normalizes untrusted OAuth client metadata URLs (`client_uri`,
 * `logo_uri`, `tos_uri`, `policy_uri`).
 */
export function sanitizeClientMetadataUrl(rawUrl: unknown): string | null {
  const parsed = parseStrictHttpOrHttpsUrl(rawUrl);
  return parsed ? parsed.toString() : null;
}

/**
 * Validates Better Auth's `POST /api/auth/oauth2/consent` redirect response
 * against the original `redirect_uri` from the signed OAuth authorization
 * query, preserving the complete returned callback URL when valid.
 */
export function getConsentCallbackRedirectUrl(
  data: unknown,
  expectedRedirectUri: unknown,
): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const record = data as { redirect?: unknown; url?: unknown };
  if (record.redirect !== true || typeof record.url !== "string") {
    return null;
  }

  const expected = parseStrictHttpOrHttpsUrl(expectedRedirectUri);
  const returned = parseStrictHttpOrHttpsUrl(record.url);
  if (!expected || !returned) {
    return null;
  }

  if (expected.protocol !== returned.protocol) {
    return null;
  }

  if (
    expected.origin !== returned.origin ||
    expected.pathname !== returned.pathname
  ) {
    return null;
  }

  return record.url;
}
