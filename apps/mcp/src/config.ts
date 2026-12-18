import { z } from "zod";

export const NODE_ENV_VALUES = ["development", "test", "production"] as const;
export type NodeEnv = (typeof NODE_ENV_VALUES)[number];

export const LOG_LEVEL_VALUES = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];

export const DEFAULT_MCP_PORT = 3002;
export const DEFAULT_LOG_LEVEL: LogLevel = "info";
export const DEFAULT_MCP_SERVICE_CLIENT_ID = "shadowapi-mcp-service";

export const DEFAULT_TRUST_PROXY_HOPS = 0;
export const MIN_TRUST_PROXY_HOPS = 0;
export const MAX_TRUST_PROXY_HOPS = 10;

export const DEFAULT_MCP_MAX_BODY_BYTES = 4_194_304;
export const MIN_MCP_MAX_BODY_BYTES = 1_024;
export const MAX_MCP_MAX_BODY_BYTES = 16_777_216;

export const DEFAULT_MCP_IP_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_MCP_IP_RATE_LIMIT_MAX = 120;
export const DEFAULT_MCP_USER_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_MCP_USER_RATE_LIMIT_MAX = 300;
export const MIN_RATE_LIMIT_WINDOW_MS = 1_000;
export const MAX_RATE_LIMIT_WINDOW_MS = 3_600_000;
export const MIN_RATE_LIMIT_MAX = 1;
export const MAX_RATE_LIMIT_MAX = 100_000;

const DEFAULT_DEV_MCP_RESOURCE_URL = "http://localhost:3002";
const DEFAULT_DEV_API_BASE_URL = "http://127.0.0.1:3001";
const DEFAULT_DEV_API_RESOURCE_URL = "http://127.0.0.1:3001";
const DEFAULT_DEV_OAUTH_ISSUER_URL = "http://localhost:3000";
const DEFAULT_DEV_OAUTH_JWKS_URL = "http://127.0.0.1:3001/api/auth/jwks";
const DEFAULT_DEV_OAUTH_TOKEN_ENDPOINT = "http://127.0.0.1:3001/api/auth/oauth2/token";

const MIN_SECRET_BYTES = 32;
const MAX_CLIENT_ID_LENGTH = 128;
const CLIENT_ID_REGEX = /^[A-Za-z0-9._-]+$/;
const PLACEHOLDER_SECRETS = new Set([
  "replace-with-a-random-secret",
  "better-auth-secret-12345678901234567890",
]);

export interface McpServiceClientConfig {
  readonly clientId: string;
  readonly clientSecret: string;
}

export interface McpRateLimitRuleConfig {
  readonly windowMs: number;
  readonly maxRequests: number;
}

export type TrustProxySetting = false | number;

export interface McpConfig {
  readonly nodeEnv: NodeEnv;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly mcpResourceUrl: string;
  readonly apiBaseUrl: string;
  readonly apiResourceUrl: string;
  readonly oauthIssuerUrl: string;
  readonly oauthJwksUrl: string;
  readonly oauthTokenEndpoint: string;
  readonly serviceClient: McpServiceClientConfig | null;
  readonly trustProxyHops?: number;
  readonly maxBodyBytes?: number;
  readonly ipRateLimit?: McpRateLimitRuleConfig;
  readonly userRateLimit?: McpRateLimitRuleConfig;
}

export class McpConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpConfigError";
  }
}

export const mcpEnvSchema = z.object({
  NODE_ENV: z.enum(NODE_ENV_VALUES, {
    error: "NODE_ENV must be set to development, test, or production",
  }),
  PORT: z.string().optional(),
  LOG_LEVEL: z.string().optional(),
  MCP_RESOURCE_URL: z.string().optional(),
  API_BASE_URL: z.string().optional(),
  API_RESOURCE_URL: z.string().optional(),
  OAUTH_ISSUER_URL: z.string().optional(),
  OAUTH_JWKS_URL: z.string().optional(),
  OAUTH_TOKEN_ENDPOINT: z.string().optional(),
  MCP_SERVICE_CLIENT_ID: z.string().optional(),
  MCP_SERVICE_CLIENT_SECRET: z.string().optional(),
  TRUST_PROXY_HOPS: z.string().optional(),
  MCP_MAX_BODY_BYTES: z.string().optional(),
  MCP_IP_RATE_LIMIT_WINDOW_MS: z.string().optional(),
  MCP_IP_RATE_LIMIT_MAX: z.string().optional(),
  MCP_USER_RATE_LIMIT_WINDOW_MS: z.string().optional(),
  MCP_USER_RATE_LIMIT_MAX: z.string().optional(),
});

function normalizeNonEmpty(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseBoundedInt(
  rawValue: string | undefined,
  defaultValue: number,
  minValue: number,
  maxValue: number,
  errorMessage: string,
): number {
  if (rawValue === undefined) {
    return defaultValue;
  }
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new McpConfigError(errorMessage);
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < minValue || parsed > maxValue) {
    throw new McpConfigError(errorMessage);
  }
  return parsed;
}

export function resolveTrustProxySetting(hops: number): TrustProxySetting {
  if (
    !Number.isInteger(hops) ||
    hops < MIN_TRUST_PROXY_HOPS ||
    hops > MAX_TRUST_PROXY_HOPS
  ) {
    throw new McpConfigError(
      `TRUST_PROXY_HOPS must be an integer between ${MIN_TRUST_PROXY_HOPS} and ${MAX_TRUST_PROXY_HOPS}`,
    );
  }
  return hops === 0 ? false : hops;
}

function parsePort(rawPort: string | undefined): number {
  return parseBoundedInt(
    rawPort,
    DEFAULT_MCP_PORT,
    1,
    65535,
    "PORT must be an integer between 1 and 65535",
  );
}

function parseLogLevel(rawLogLevel: string | undefined): LogLevel {
  if (rawLogLevel === undefined) {
    return DEFAULT_LOG_LEVEL;
  }
  const trimmed = rawLogLevel.trim();
  if ((LOG_LEVEL_VALUES as readonly string[]).includes(trimmed)) {
    return trimmed as LogLevel;
  }
  throw new McpConfigError(
    "LOG_LEVEL must be one of: debug, info, warn, error",
  );
}

function validateUrl(
  name: string,
  rawValue: string | undefined,
  nodeEnv: NodeEnv,
  devDefault: string,
  options?: { requireNonRootPath?: boolean; originOnly?: boolean },
): string {
  const candidate = normalizeNonEmpty(rawValue);
  const value =
    candidate ?? (nodeEnv === "production" ? undefined : devDefault);

  if (value === undefined) {
    throw new McpConfigError(`${name} is required in production`);
  }

  if (rawValue !== undefined && candidate === undefined) {
    throw new McpConfigError(`${name} must not be empty`);
  }

  if (value.includes("?") || value.includes("#")) {
    throw new McpConfigError(
      `${name} must not contain query parameters or fragments`,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new McpConfigError(`${name} must be a valid absolute URL`);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new McpConfigError(`${name} must use http or https`);
  }

  if (nodeEnv === "production" && parsed.protocol !== "https:") {
    throw new McpConfigError(`${name} must use https in production`);
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new McpConfigError(`${name} must not contain embedded credentials`);
  }

  if (parsed.search !== "" || parsed.hash !== "") {
    throw new McpConfigError(
      `${name} must not contain query parameters or fragments`,
    );
  }

  if (options?.originOnly && parsed.pathname !== "/") {
    throw new McpConfigError(`${name} must be an origin without a path`);
  }

  if (options?.requireNonRootPath && parsed.pathname === "/") {
    throw new McpConfigError(`${name} must include an endpoint path`);
  }

  if (parsed.pathname === "/") {
    return parsed.origin;
  }
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${normalizedPath || ""}`;
}

function validateServiceClientId(rawId: string): string {
  if (rawId.length === 0 || rawId.length > MAX_CLIENT_ID_LENGTH) {
    throw new McpConfigError(
      `MCP_SERVICE_CLIENT_ID must be between 1 and ${MAX_CLIENT_ID_LENGTH} characters`,
    );
  }
  if (!CLIENT_ID_REGEX.test(rawId)) {
    throw new McpConfigError(
      "MCP_SERVICE_CLIENT_ID must match [A-Za-z0-9._-]+",
    );
  }
  return rawId;
}

function validateServiceClientSecret(rawSecret: string): string {
  if (rawSecret.trim() !== rawSecret) {
    throw new McpConfigError(
      "MCP_SERVICE_CLIENT_SECRET must not have leading or trailing whitespace",
    );
  }
  if (Buffer.byteLength(rawSecret, "utf8") < MIN_SECRET_BYTES) {
    throw new McpConfigError(
      `MCP_SERVICE_CLIENT_SECRET must be at least ${MIN_SECRET_BYTES} bytes`,
    );
  }
  if (PLACEHOLDER_SECRETS.has(rawSecret.toLowerCase())) {
    throw new McpConfigError(
      "MCP_SERVICE_CLIENT_SECRET must not use a placeholder value",
    );
  }
  return rawSecret;
}

function parseServiceClient(
  rawId: string | undefined,
  rawSecret: string | undefined,
  nodeEnv: NodeEnv,
): McpServiceClientConfig | null {
  const hasId = rawId !== undefined && rawId !== "";
  const hasSecret = rawSecret !== undefined && rawSecret !== "";

  if (!hasId && !hasSecret) {
    if (nodeEnv === "production") {
      throw new McpConfigError(
        "MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET are required in production",
      );
    }
    if (rawId === "" || rawSecret === "") {
      throw new McpConfigError(
        "MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET must not be empty",
      );
    }
    return null;
  }

  if (!hasId) {
    throw new McpConfigError(
      "MCP_SERVICE_CLIENT_ID is required when MCP_SERVICE_CLIENT_SECRET is set",
    );
  }

  if (!hasSecret) {
    throw new McpConfigError(
      "MCP_SERVICE_CLIENT_SECRET is required when MCP_SERVICE_CLIENT_ID is set",
    );
  }

  return Object.freeze({
    clientId: validateServiceClientId(rawId),
    clientSecret: validateServiceClientSecret(rawSecret),
  });
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) {
      const prop = (value as Record<string, unknown>)[key];
      if (prop !== null && typeof prop === "object") {
        deepFreeze(prop);
      }
    }
    Object.freeze(value);
  }
  return value;
}

export function getMcpConfig(
  env: Record<string, string | undefined> = process.env,
): McpConfig {
  const parsedEnv = mcpEnvSchema.safeParse(env);
  if (!parsedEnv.success) {
    const firstIssue = parsedEnv.error.issues[0];
    throw new McpConfigError(
      firstIssue?.message ?? "Invalid MCP environment configuration",
    );
  }

  const data = parsedEnv.data;
  const nodeEnv = data.NODE_ENV;

  const config: McpConfig = {
    nodeEnv,
    port: parsePort(data.PORT),
    logLevel: parseLogLevel(data.LOG_LEVEL),
    mcpResourceUrl: validateUrl(
      "MCP_RESOURCE_URL",
      data.MCP_RESOURCE_URL,
      nodeEnv,
      DEFAULT_DEV_MCP_RESOURCE_URL,
      { originOnly: true },
    ),
    apiBaseUrl: validateUrl(
      "API_BASE_URL",
      data.API_BASE_URL,
      nodeEnv,
      DEFAULT_DEV_API_BASE_URL,
    ),
    apiResourceUrl: validateUrl(
      "API_RESOURCE_URL",
      data.API_RESOURCE_URL,
      nodeEnv,
      DEFAULT_DEV_API_RESOURCE_URL,
      { originOnly: true },
    ),
    oauthIssuerUrl: validateUrl(
      "OAUTH_ISSUER_URL",
      data.OAUTH_ISSUER_URL,
      nodeEnv,
      DEFAULT_DEV_OAUTH_ISSUER_URL,
    ),
    oauthJwksUrl: validateUrl(
      "OAUTH_JWKS_URL",
      data.OAUTH_JWKS_URL,
      nodeEnv,
      DEFAULT_DEV_OAUTH_JWKS_URL,
      { requireNonRootPath: true },
    ),
    oauthTokenEndpoint: validateUrl(
      "OAUTH_TOKEN_ENDPOINT",
      data.OAUTH_TOKEN_ENDPOINT,
      nodeEnv,
      DEFAULT_DEV_OAUTH_TOKEN_ENDPOINT,
      { requireNonRootPath: true },
    ),
    serviceClient: parseServiceClient(
      data.MCP_SERVICE_CLIENT_ID,
      data.MCP_SERVICE_CLIENT_SECRET,
      nodeEnv,
    ),
    trustProxyHops: parseBoundedInt(
      data.TRUST_PROXY_HOPS,
      DEFAULT_TRUST_PROXY_HOPS,
      MIN_TRUST_PROXY_HOPS,
      MAX_TRUST_PROXY_HOPS,
      `TRUST_PROXY_HOPS must be an integer between ${MIN_TRUST_PROXY_HOPS} and ${MAX_TRUST_PROXY_HOPS}`,
    ),
    maxBodyBytes: parseBoundedInt(
      data.MCP_MAX_BODY_BYTES,
      DEFAULT_MCP_MAX_BODY_BYTES,
      MIN_MCP_MAX_BODY_BYTES,
      MAX_MCP_MAX_BODY_BYTES,
      `MCP_MAX_BODY_BYTES must be an integer between ${MIN_MCP_MAX_BODY_BYTES} and ${MAX_MCP_MAX_BODY_BYTES}`,
    ),
    ipRateLimit: {
      windowMs: parseBoundedInt(
        data.MCP_IP_RATE_LIMIT_WINDOW_MS,
        DEFAULT_MCP_IP_RATE_LIMIT_WINDOW_MS,
        MIN_RATE_LIMIT_WINDOW_MS,
        MAX_RATE_LIMIT_WINDOW_MS,
        `MCP_IP_RATE_LIMIT_WINDOW_MS must be an integer between ${MIN_RATE_LIMIT_WINDOW_MS} and ${MAX_RATE_LIMIT_WINDOW_MS}`,
      ),
      maxRequests: parseBoundedInt(
        data.MCP_IP_RATE_LIMIT_MAX,
        DEFAULT_MCP_IP_RATE_LIMIT_MAX,
        MIN_RATE_LIMIT_MAX,
        MAX_RATE_LIMIT_MAX,
        `MCP_IP_RATE_LIMIT_MAX must be an integer between ${MIN_RATE_LIMIT_MAX} and ${MAX_RATE_LIMIT_MAX}`,
      ),
    },
    userRateLimit: {
      windowMs: parseBoundedInt(
        data.MCP_USER_RATE_LIMIT_WINDOW_MS,
        DEFAULT_MCP_USER_RATE_LIMIT_WINDOW_MS,
        MIN_RATE_LIMIT_WINDOW_MS,
        MAX_RATE_LIMIT_WINDOW_MS,
        `MCP_USER_RATE_LIMIT_WINDOW_MS must be an integer between ${MIN_RATE_LIMIT_WINDOW_MS} and ${MAX_RATE_LIMIT_WINDOW_MS}`,
      ),
      maxRequests: parseBoundedInt(
        data.MCP_USER_RATE_LIMIT_MAX,
        DEFAULT_MCP_USER_RATE_LIMIT_MAX,
        MIN_RATE_LIMIT_MAX,
        MAX_RATE_LIMIT_MAX,
        `MCP_USER_RATE_LIMIT_MAX must be an integer between ${MIN_RATE_LIMIT_MAX} and ${MAX_RATE_LIMIT_MAX}`,
      ),
    },
  };

  return deepFreeze(config);
}
