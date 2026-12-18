import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import {
  drizzleAdapter,
  type DB as DrizzleAdapterDB,
} from "@better-auth/drizzle-adapter";
import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";

import type { Database } from "../db/client.js";
import type { RateLimitOptions } from "../rate-limit/rate-limit.types.js";
import { VERIFIED_CLIENT_IP_HEADER } from "./client-ip-signature.js";
import {
  DELEGATED_API_ACCESS_TOKEN_TTL_SECONDS,
  DEFAULT_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS,
  SHADOWAPI_OAUTH_SCOPES,
  type AuthConfig,
  type GoogleCredentials,
  type OAuthConfig,
} from "./config.js";
import { createTokenExchangeExtension } from "./token-exchange.js";

/**
 * Approved ShadowAPI OAuth 2.1 resource scopes (excludes `openid` and
 * `offline_access` per approved architecture).
 */
export { SHADOWAPI_OAUTH_SCOPES };

function resolveOAuthConfig(config: AuthConfig): OAuthConfig {
  return (
    config.oauth ?? {
      frontendUrl: config.baseUrl,
      mcpResourceUrl: "http://localhost:3002",
      apiResourceUrl: config.baseUrl,
      cookieDomain: null,
      mcpAccessTokenExpiresIn: DEFAULT_MCP_ACCESS_TOKEN_EXPIRES_IN_SECONDS,
      apiAccessTokenExpiresIn: DELEGATED_API_ACCESS_TOKEN_TTL_SECONDS,
    }
  );
}

/**
 * Builds a Better Auth instance backed by the supplied Drizzle database.
 *
 * This function owns nothing: it does not create a pool, it does not read
 * environment variables, and it does not take ownership of the connection.
 * The caller creates and manages the single PostgreSQL pool for the whole
 * process and passes the ready Drizzle instance in. This preserves the
 * single-pool-per-process architecture.
 *
 * Validation happens before the instance is created: the caller passes an
 * already-validated `AuthConfig` from `getAuthConfig()`. `BETTER_AUTH_SECRET`
 * is read only from that object and is never re-read from `process.env`, so
 * this module cannot run with a different secret than the one that was
 * validated.
 *
 * Better Auth reuses the supplied Drizzle instance; it reads table definitions
 * from the instance's schema (`db._.fullSchema`) and only issues queries when
 * an authentication request is actually handled. Constructing the instance
 * performs no database I/O.
 */
export interface CreateAuthOptions {
  /** Dedicated confidential MCP service client ID allowed to perform RFC 8693 exchanges. */
  mcpServiceClientId?: string;
  /** Optional Layer B (client) and Layer C (user) rate limits for token exchange. */
  tokenExchangeRateLimit?: {
    client?: RateLimitOptions;
    user?: RateLimitOptions;
  };
}

export function createAuth(
  db: Database,
  config: AuthConfig,
  options: CreateAuthOptions = {},
) {
  const oauth = resolveOAuthConfig(config);
  const trustedOrigins = Array.from(
    new Set([config.baseUrl, oauth.frontendUrl]),
  );

  return betterAuth({
    secret: config.secret,
    baseURL: config.baseUrl,
    trustedOrigins,
    disabledPaths: ["/token"],
    database: drizzleAdapter(db as unknown as DrizzleAdapterDB, {
      provider: "pg",
      schemaName: "auth",
    }),
    emailAndPassword: {
      enabled: true,
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
      ipAddress: {
        ipAddressHeaders: [VERIFIED_CLIENT_IP_HEADER],
      },
      ...(oauth.cookieDomain
        ? {
            crossSubDomainCookies: {
              enabled: true,
              domain: oauth.cookieDomain,
            },
          }
        : {}),
    },
    // Replaced by category-based Express rate limiting ahead of toNodeHandler.
    rateLimit: {
      enabled: false,
    },
    telemetry: {
      enabled: false,
    },
    plugins: [
      jwt({
        disableSettingJwtHeader: true,
        jwks: {
          keyPairConfig: {
            alg: "EdDSA",
            crv: "Ed25519",
          },
        },
        jwt: {
          issuer: config.baseUrl,
        },
      }),
      mcp({
        loginPage: `${oauth.frontendUrl}/sign-in`,
        consentPage: `${oauth.frontendUrl}/consent`,
        resource: oauth.mcpResourceUrl,
        resources: [
          {
            identifier: oauth.mcpResourceUrl,
            name: "ShadowAPI MCP",
            accessTokenTtl: oauth.mcpAccessTokenExpiresIn,
          },
          {
            identifier: oauth.apiResourceUrl,
            name: "ShadowAPI REST API",
            accessTokenTtl: oauth.apiAccessTokenExpiresIn,
          },
        ],
        accessTokenExpiresIn: oauth.mcpAccessTokenExpiresIn,
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
        allowDynamicClientRegistration: false,
        allowUnauthenticatedClientRegistration: false,
        extensions: [
          createTokenExchangeExtension({
            db,
            oauth,
            issuer: config.baseUrl,
            allowedClientId: options.mcpServiceClientId,
            rateLimit: options.tokenExchangeRateLimit,
          }),
        ],
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
    ...(config.google
      ? { socialProviders: toSocialProviders(config.google, oauth.frontendUrl) }
      : {}),
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Google sign-in is configured only when both credentials were validated. The
 * provider function is a lazy factory, so calling `createAuth` does not perform
 * network access or OAuth discovery; Better Auth invokes it when a provider is
 * actually needed.
 */
function toSocialProviders(
  credentials: GoogleCredentials,
  frontendUrl: string,
) {
  const normalizedFrontendOrigin = new URL(frontendUrl).origin;
  return {
    google: () => ({
      clientId: credentials.clientId,
      clientSecret: credentials.clientSecret,
      redirectURI: `${normalizedFrontendOrigin}/api/auth/callback/google`,
    }),
  };
}