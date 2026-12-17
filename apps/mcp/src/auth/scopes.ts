/**
 * Approved ShadowAPI OAuth 2.1 resource scopes for `apps/mcp`.
 *
 * `apps/mcp` maintains its own frozen copy rather than importing from
 * `apps/api` so the two services stay decoupled at the workspace boundary.
 * Keep this list synchronized with `SHADOWAPI_OAUTH_SCOPES` in
 * `apps/api/src/auth/config.ts`.
 */
export const SHADOWAPI_OAUTH_SCOPES = [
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

export const APPROVED_MCP_SCOPE_SET: ReadonlySet<string> = new Set(
  SHADOWAPI_OAUTH_SCOPES,
);
