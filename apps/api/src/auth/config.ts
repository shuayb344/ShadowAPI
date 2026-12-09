import { getNodeEnv, type NodeEnv } from "../server-config.js";

const BETTER_AUTH_URL_ENV = "BETTER_AUTH_URL";
const BETTER_AUTH_SECRET_ENV = "BETTER_AUTH_SECRET";
const GOOGLE_CLIENT_ID_ENV = "GOOGLE_CLIENT_ID";
const GOOGLE_CLIENT_SECRET_ENV = "GOOGLE_CLIENT_SECRET";

const MIN_AUTH_SECRET_BYTES = 32;
const AUTH_SECRET_PLACEHOLDERS = new Set([
  "replace-with-a-random-secret",
  "better-auth-secret-12345678901234567890",
]);

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
}

export interface AuthConfig {
  /** Absolute frontend origin used as Better Auth's `baseURL`. */
  baseUrl: string;
  /** Private signing/encryption secret. Never logged or included in errors. */
  secret: string;
  /** `null` when Google sign-in is not configured. */
  google: GoogleCredentials | null;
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
function readSecret(env: NodeJS.ProcessEnv): string {
  const raw = env[BETTER_AUTH_SECRET_ENV];

  if (raw === undefined || raw.trim() === "") {
    throw new Error(`${BETTER_AUTH_SECRET_ENV} is not set`);
  }

  if (raw !== raw.trim()) {
    throw new Error(
      `${BETTER_AUTH_SECRET_ENV} must not have leading or trailing whitespace`,
    );
  }

  if (AUTH_SECRET_PLACEHOLDERS.has(raw.toLowerCase())) {
    throw new Error(
      `${BETTER_AUTH_SECRET_ENV} must not use an example placeholder`,
    );
  }

  if (Buffer.byteLength(raw, "utf8") < MIN_AUTH_SECRET_BYTES) {
    throw new Error(
      `${BETTER_AUTH_SECRET_ENV} must be at least ${MIN_AUTH_SECRET_BYTES} UTF-8 bytes`,
    );
  }

  return raw;
}

function readBaseUrl(env: NodeJS.ProcessEnv, mode: NodeEnv): string {
  const value = readRequiredValue(BETTER_AUTH_URL_ENV, env);

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${BETTER_AUTH_URL_ENV} must be a valid absolute URL`);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${BETTER_AUTH_URL_ENV} must use the http or https protocol`);
  }

  if (mode === "production" && url.protocol !== "https:") {
    throw new Error(`${BETTER_AUTH_URL_ENV} must use https in production`);
  }

  if (url.username || url.password) {
    throw new Error(`${BETTER_AUTH_URL_ENV} must not include credentials`);
  }

  if (url.pathname !== "/") {
    throw new Error(`${BETTER_AUTH_URL_ENV} must be an origin without a path`);
  }

  if (url.search) {
    throw new Error(
      `${BETTER_AUTH_URL_ENV} must not include a query string`,
    );
  }

  if (url.hash) {
    throw new Error(`${BETTER_AUTH_URL_ENV} must not include a fragment`);
  }

  return url.origin;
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

  return {
    baseUrl: readBaseUrl(env, mode),
    secret: readSecret(env),
    google: readGoogleCredentials(env),
  };
}
