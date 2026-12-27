import { getNodeEnv, type NodeEnv } from "../server-config.js";

const BETTER_AUTH_URL_ENV = "BETTER_AUTH_URL";
const BETTER_AUTH_SECRET_ENV = "BETTER_AUTH_SECRET";
const GOOGLE_CLIENT_ID_ENV = "GOOGLE_CLIENT_ID";
const GOOGLE_CLIENT_SECRET_ENV = "GOOGLE_CLIENT_SECRET";
const FRONTEND_URL_ENV = "FRONTEND_URL";
const MCP_RESOURCE_URL_ENV = "MCP_RESOURCE_URL";
const API_RESOURCE_URL_ENV = "API_RESOURCE_URL";
const AUTH_COOKIE_DOMAIN_ENV = "AUTH_COOKIE_DOMAIN";
const MCP_ACCESS_TOKEN_EXPIRES_IN_ENV = "MCP_ACCESS_TOKEN_EXPIRES_IN";
const MCP_SERVICE_CLIENT_ID_ENV = "MCP_SERVICE_CLIENT_ID";
const MCP_SERVICE_CLIENT_SECRET_ENV = "MCP_SERVICE_CLIENT_SECRET";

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

export const DEFAULT_MCP_SERVICE_CLIENT_ID = "shadowapi-mcp-service";
export const DEFAULT_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS = 600;
export const MIN_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS = 300;
export const MAX_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS = 900;
export const DELEGATED_API_ACCESS_TOKEN_TTL_SECONDS = 60;
const DEFAULT_DEV_MCP_RESOURCE_URL = "http://localhost:3002";

const MIN_AUTH_SECRET_BYTES = 32;
const AUTH_SECRET_PLACEHOLDERS = new Set([
  "replace-with-a-random-secret",
  "better-auth-secret-12345678901234567890",
]);
const MAX_MCP_SERVICE_CLIENT_ID_LENGTH = 128;
const MCP_SERVICE_CLIENT_ID_REGEX = /^[A-Za-z0-9._-]+$/;

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

export interface OAuthConfig {
  /** Absolute frontend origin used for login/consent redirects and trustedOrigins. */
  frontendUrl: string;
  /** Canonical MCP protected resource identifier (RFC 8707 / RFC 9728). */
  mcpResourceUrl: string;
  /** Canonical REST API resource identifier (RFC 8707). */
  apiResourceUrl: string;
  /** Optional cross-subdomain cookie domain (e.g. `.shadowapi.com`). */
  cookieDomain: string | null;
  /** MCP access token lifetime in seconds (300..900, default 600). */
  mcpAccessTokenExpiresIn: number;
  /** Delegated API access token lifetime in seconds (fixed 60). */
  apiAccessTokenExpiresIn: number;
}

export interface AuthConfig {
  /** Absolute authorization server / API origin used as Better Auth's `baseURL`. */
  baseUrl: string;
  /** Private signing/encryption secret. Never logged or included in errors. */
  secret: string;
  /** `null` when Google sign-in is not configured. */
  google: GoogleCredentials | null;
  /** OAuth 2.1, MCP, and cross-subdomain cookie settings. */
  oauth?: OAuthConfig;
}

export interface McpServiceClientConfig {
  /** Dedicated confidential OAuth client ID for the `apps/mcp` service. */
  clientId: string;
  /** Plaintext client secret used only to hash/verify against `oauth_client`. */
  clientSecret: string;
}

function readRequiredValue(name: string, env: NodeJS.ProcessEnv): string {
  const value = env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is not set`);
  }

  return value;
}

function readOptionalValue(
  name: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const value = env[name]?.trim();

  return value ? value : undefined;
}

/**
 * Parses `BETTER_AUTH_URL` and returns its normalized origin.
 *
 * Better Auth builds the OAuth callback URL and its default trusted origin from
 * this value, so it must be the frontend's public origin: a bare http/https
 * origin with no credentials, path, query string, or fragment.
 */
function validateSecretValue(
  envName: string,
  raw: string | undefined,
): string {
  if (raw === undefined || raw.trim() === "") {
    throw new Error(`${envName} is not set`);
  }

  if (raw !== raw.trim()) {
    throw new Error(
      `${envName} must not have leading or trailing whitespace`,
    );
  }

  if (AUTH_SECRET_PLACEHOLDERS.has(raw.toLowerCase())) {
    throw new Error(
      `${envName} must not use an example placeholder`,
    );
  }

  if (Buffer.byteLength(raw, "utf8") < MIN_AUTH_SECRET_BYTES) {
    throw new Error(
      `${envName} must be at least ${MIN_AUTH_SECRET_BYTES} UTF-8 bytes`,
    );
  }

  return raw;
}

function readSecret(env: NodeJS.ProcessEnv): string {
  return validateSecretValue(BETTER_AUTH_SECRET_ENV, env[BETTER_AUTH_SECRET_ENV]);
}

function isLoopbackHostname(hostname: string): boolean {
  if (hostname === "localhost" || hostname === "[::1]") {
    return true;
  }
  const parts = hostname.split(".");
  return (
    parts.length === 4 &&
    parts[0] === "127" &&
    parts.every((part) => /^\d+$/.test(part) && Number(part) <= 255)
  );
}

function validateOriginUrl(
  envName: string,
  value: string,
  mode: NodeEnv,
  options: { allowLoopbackHttpOnly?: boolean; allowPath?: boolean } = {},
): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${envName} must be a valid absolute URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${envName} must use the http or https protocol`);
  }

  if (mode === "production" && url.protocol !== "https:") {
    throw new Error(`${envName} must use https in production`);
  }

  if (
    options.allowLoopbackHttpOnly &&
    url.protocol === "http:" &&
    !isLoopbackHostname(url.hostname)
  ) {
    throw new Error(
      `${envName} must use https (http is allowed only for localhost/loopback hosts)`,
    );
  }

  if (url.username || url.password) {
    throw new Error(`${envName} must not include credentials`);
  }

  if (!options.allowPath && url.pathname !== "/") {
    throw new Error(`${envName} must be an origin without a path`);
  }

  if (url.search) {
    throw new Error(`${envName} must not include a query string`);
  }

  if (url.hash) {
    throw new Error(`${envName} must not include a fragment`);
  }

  if (url.pathname === "/") {
    return url.origin;
  }
  const normalizedPath = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${normalizedPath || ""}`;
}

function readBaseUrl(env: NodeJS.ProcessEnv, mode: NodeEnv): string {
  const value = readRequiredValue(BETTER_AUTH_URL_ENV, env);
  return validateOriginUrl(BETTER_AUTH_URL_ENV, value, mode);
}

function readOAuthOrigin(
  envName: string,
  env: NodeJS.ProcessEnv,
  mode: NodeEnv,
  fallback: string,
  options: { allowLoopbackHttpOnly?: boolean; allowPath?: boolean } = {},
): string {
  const raw = readOptionalValue(envName, env);
  if (!raw) {
    if (mode === "production") {
      throw new Error(`${envName} is not set`);
    }
    return fallback;
  }

  return validateOriginUrl(envName, raw, mode, options);
}

function readAuthCookieDomain(
  env: NodeJS.ProcessEnv,
  mode: NodeEnv,
): string | null {
  const raw = readOptionalValue(AUTH_COOKIE_DOMAIN_ENV, env);
  if (!raw) {
    return null;
  }

  if (
    /\s/.test(raw) ||
    raw.includes("://") ||
    raw.includes("/") ||
    raw.includes(":")
  ) {
    throw new Error(
      `${AUTH_COOKIE_DOMAIN_ENV} must be a bare domain name without protocol, port, or path`,
    );
  }

  const trimmedLeadingDot = raw.startsWith(".") ? raw.slice(1) : raw;
  if (
    trimmedLeadingDot.length === 0 ||
    trimmedLeadingDot.endsWith(".") ||
    trimmedLeadingDot.includes("..") ||
    !trimmedLeadingDot.includes(".")
  ) {
    throw new Error(
      `${AUTH_COOKIE_DOMAIN_ENV} must be a valid domain (e.g. .shadowapi.com)`,
    );
  }

  if (
    mode === "production" &&
    (trimmedLeadingDot === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(trimmedLeadingDot))
  ) {
    throw new Error(
      `${AUTH_COOKIE_DOMAIN_ENV} must not be localhost or an IP address in production`,
    );
  }

  return raw.toLowerCase();
}

function isHostWithinCookieDomain(
  hostname: string,
  cookieDomain: string,
): boolean {
  const normalizedHost = hostname.toLowerCase();
  const normalizedDomain = cookieDomain.startsWith(".")
    ? cookieDomain.slice(1).toLowerCase()
    : cookieDomain.toLowerCase();

  return (
    normalizedHost === normalizedDomain ||
    normalizedHost.endsWith(`.${normalizedDomain}`)
  );
}

function readMcpAccessTokenExpiresIn(env: NodeJS.ProcessEnv): number {
  const raw = readOptionalValue(MCP_ACCESS_TOKEN_EXPIRES_IN_ENV, env);
  if (!raw) {
    return DEFAULT_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS;
  }

  if (!/^\d+$/.test(raw)) {
    throw new Error(
      `${MCP_ACCESS_TOKEN_EXPIRES_IN_ENV} must be an integer between ${MIN_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS} and ${MAX_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS}`,
    );
  }

  const parsed = Number(raw);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS ||
    parsed > MAX_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS
  ) {
    throw new Error(
      `${MCP_ACCESS_TOKEN_EXPIRES_IN_ENV} must be an integer between ${MIN_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS} and ${MAX_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS}`,
    );
  }

  return parsed;
}

/**
 * Google sign-in is optional, but its credentials are all-or-nothing. A single
 * present value is a configuration error rather than a silently disabled
 * provider, so this function rejects the configuration when it is called.
 *
 * `getAuthConfig()` calls this during API startup, so a half-configured
 * Google provider fails startup before the database pool is created.
 */
function readGoogleCredentials(
  env: NodeJS.ProcessEnv,
): GoogleCredentials | null {
  const clientId = readOptionalValue(GOOGLE_CLIENT_ID_ENV, env);
  const clientSecret = readOptionalValue(GOOGLE_CLIENT_SECRET_ENV, env);

  if (!clientId && !clientSecret) {
    return null;
  }

  if (!clientId || !clientSecret) {
    throw new Error(
      `${GOOGLE_CLIENT_ID_ENV} and ${GOOGLE_CLIENT_SECRET_ENV} must be set together`,
    );
  }

  return { clientId, clientSecret };
}

/**
 * Reads and validates the authentication configuration.
 *
 * Validation runs before any Better Auth instance is created, so a missing or
 * malformed value fails fast. Error messages name the variable but never include
 * its value: the secret must not leak into logs or HTTP responses.
 */
export function getAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): AuthConfig {
  const mode = getNodeEnv(env);
  const baseUrl = readBaseUrl(env, mode);
  const secret = readSecret(env);
  const google = readGoogleCredentials(env);
  const frontendUrl = readOAuthOrigin(FRONTEND_URL_ENV, env, mode, baseUrl);
  const cookieDomain = readAuthCookieDomain(env, mode);

  if (cookieDomain !== null) {
    const baseHostname = new URL(baseUrl).hostname;
    const frontendHostname = new URL(frontendUrl).hostname;

    if (
      !isHostWithinCookieDomain(baseHostname, cookieDomain) ||
      !isHostWithinCookieDomain(frontendHostname, cookieDomain)
    ) {
      throw new Error(
        `${AUTH_COOKIE_DOMAIN_ENV} must be a parent domain of both ${BETTER_AUTH_URL_ENV} and ${FRONTEND_URL_ENV}`,
      );
    }
  }

  return {
    baseUrl,
    secret,
    google,
    oauth: {
      frontendUrl,
      mcpResourceUrl: readOAuthOrigin(
        MCP_RESOURCE_URL_ENV,
        env,
        mode,
        DEFAULT_DEV_MCP_RESOURCE_URL,
        { allowLoopbackHttpOnly: true, allowPath: true },
      ),
      apiResourceUrl: readOAuthOrigin(API_RESOURCE_URL_ENV, env, mode, baseUrl),
      cookieDomain,
      mcpAccessTokenExpiresIn: readMcpAccessTokenExpiresIn(env),
      apiAccessTokenExpiresIn: DELEGATED_API_ACCESS_TOKEN_TTL_SECONDS,
    },
  };
}

/**
 * Reads and validates the dedicated confidential MCP service client configuration.
 *
 * Rules:
 * - In development/test, when both `MCP_SERVICE_CLIENT_ID` and
 *   `MCP_SERVICE_CLIENT_SECRET` are unset, returns `null` (skip provisioning).
 * - In production, both variables are mandatory.
 * - Setting only one of the two variables fails configuration immediately.
 * - Never logs or echoes the configured secret in error messages.
 */
export function getMcpServiceClientConfig(
  env: NodeJS.ProcessEnv = process.env,
): McpServiceClientConfig | null {
  const mode = getNodeEnv(env);
  const rawClientId = env[MCP_SERVICE_CLIENT_ID_ENV];
  const rawClientSecret = env[MCP_SERVICE_CLIENT_SECRET_ENV];

  const hasClientId = rawClientId !== undefined && rawClientId.trim() !== "";
  const hasClientSecret =
    rawClientSecret !== undefined && rawClientSecret.trim() !== "";

  if (!hasClientId && !hasClientSecret) {
    if (mode === "production") {
      throw new Error(
        `${MCP_SERVICE_CLIENT_ID_ENV} and ${MCP_SERVICE_CLIENT_SECRET_ENV} are required in production`,
      );
    }
    return null;
  }

  if (!hasClientId || !hasClientSecret) {
    throw new Error(
      `${MCP_SERVICE_CLIENT_ID_ENV} and ${MCP_SERVICE_CLIENT_SECRET_ENV} must be set together`,
    );
  }

  if (rawClientId !== rawClientId.trim()) {
    throw new Error(
      `${MCP_SERVICE_CLIENT_ID_ENV} must not have leading or trailing whitespace`,
    );
  }

  if (
    rawClientId.length > MAX_MCP_SERVICE_CLIENT_ID_LENGTH ||
    !MCP_SERVICE_CLIENT_ID_REGEX.test(rawClientId)
  ) {
    throw new Error(
      `${MCP_SERVICE_CLIENT_ID_ENV} must be 1-${MAX_MCP_SERVICE_CLIENT_ID_LENGTH} characters matching [A-Za-z0-9._-]+`,
    );
  }

  const clientSecret = validateSecretValue(
    MCP_SERVICE_CLIENT_SECRET_ENV,
    rawClientSecret,
  );

  return {
    clientId: rawClientId,
    clientSecret,
  };
}
