/**
 * Server-side environment validation for the Next.js application.
 *
 * This module is pure: it reads only the environment object it receives. It is
 * used by `instrumentation.ts` during Node.js runtime startup. A failed check
 * makes affected requests return HTTP 500; it is tested directly without
 * starting Next.js.
 */

export type WebEnvSource = Record<string, string | undefined>;

export interface WebEnvConfig {
  /** Normalized upstream API origin. */
  apiBaseUrl: string;
  /** True when this process must enforce production proxy settings. */
  isProduction: boolean;
  /** Present only when production client-IP signing is configured. */
  signingSecret?: string;
}

export class WebEnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebEnvError";
  }
}

const MIN_PROXY_SECRET_BYTES = 32;
const SUPPORTED_NODE_ENVS = new Set(["development", "test", "production"]);

function resolveApiBaseUrl(rawValue: string | undefined): URL {
  const value = rawValue?.trim();

  if (!value) {
    throw new WebEnvError("API_BASE_URL is not set");
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new WebEnvError("API_BASE_URL must be a valid URL");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new WebEnvError("API_BASE_URL must use the http or https protocol");
  }

  if (url.username || url.password) {
    throw new WebEnvError("API_BASE_URL must not contain credentials");
  }

  if (url.pathname !== "/" || url.search || url.hash) {
    throw new WebEnvError(
      "API_BASE_URL must be an origin without a path, query, or fragment",
    );
  }

  return url;
}

function resolveSigningSecret(rawValue: string | undefined): string {
  if (rawValue === undefined || rawValue === "") {
    throw new WebEnvError("AUTH_PROXY_CLIENT_IP_SECRET is not set in production");
  }

  if (rawValue.trim() !== rawValue) {
    throw new WebEnvError(
      "AUTH_PROXY_CLIENT_IP_SECRET must not have leading or trailing whitespace",
    );
  }

  if (new TextEncoder().encode(rawValue).byteLength < MIN_PROXY_SECRET_BYTES) {
    throw new WebEnvError(
      `AUTH_PROXY_CLIENT_IP_SECRET must be at least ${MIN_PROXY_SECRET_BYTES} UTF-8 bytes`,
    );
  }

  return rawValue;
}

/**
 * Returns the single production-mode rule used by startup validation and the
 * auth proxy. Self-hosted production and Vercel production must agree, so both
 * callers use this function instead of reading the variables separately.
 *
 * `NODE_ENV` is not trimmed. A padded or unknown value is rejected instead of
 * being treated as a different mode.
 */
export function isProductionWebEnv(env: WebEnvSource): boolean {
  const nodeEnv = env.NODE_ENV;

  if (nodeEnv !== undefined && !SUPPORTED_NODE_ENVS.has(nodeEnv)) {
    throw new WebEnvError(
      "NODE_ENV must be set to development, test, or production",
    );
  }

  const isVercel = env.VERCEL === "1";

  if (isVercel && nodeEnv !== undefined && nodeEnv !== "production") {
    throw new WebEnvError("NODE_ENV must be production when VERCEL=1");
  }

  return nodeEnv === "production" || isVercel;
}

/**
 * Validates the runtime environment and returns normalized settings.
 *
 * Production is `NODE_ENV=production` (self-hosted) or `VERCEL=1` (Vercel).
 * Both activate HTTPS and a mandatory signing secret.
 */
export function validateWebEnv(env: WebEnvSource): WebEnvConfig {
  const isProduction = isProductionWebEnv(env);
  const baseUrl = resolveApiBaseUrl(env.API_BASE_URL);

  if (isProduction && baseUrl.protocol !== "https:") {
    throw new WebEnvError("API_BASE_URL must use https in production");
  }

  const signingSecret = isProduction
    ? resolveSigningSecret(env.AUTH_PROXY_CLIENT_IP_SECRET)
    : undefined;

  return {
    apiBaseUrl: baseUrl.origin,
    isProduction,
    signingSecret,
  };
}

/**
 * Resolves the validated API origin for server components without throwing
 * when optional/unrelated environment variables are absent.
 */
export function resolveServerApiOrigin(env: WebEnvSource): string | null {
  try {
    const isProduction = isProductionWebEnv(env);
    const baseUrl = resolveApiBaseUrl(env.API_BASE_URL);
    if (isProduction && baseUrl.protocol !== "https:") {
      return null;
    }
    return baseUrl.origin;
  } catch {
    return null;
  }
}
