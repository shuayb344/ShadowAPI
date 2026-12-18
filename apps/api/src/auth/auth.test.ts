import { getIP } from "better-auth/api";
import { drizzle } from "drizzle-orm/node-postgres";
import { describe, expect, it } from "vitest";

import type { Database } from "../db/client.js";
import * as schema from "../db/schema.js";
import { SHADOWAPI_OAUTH_SCOPES, createAuth } from "./auth.js";
import { VERIFIED_CLIENT_IP_HEADER } from "./client-ip-signature.js";
import { getAuthConfig } from "./config.js";

function fakeEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "development",
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
    ...overrides,
  };
}

/**
 * A real `NodePgDatabase` with no client attached. `drizzle.mock()` never opens
 * a connection, so it exercises the real adapter and Better Auth code paths
 * instead of a hand-written fake. The cast only reconciles the mock's `$client`
 * placeholder with the production `Database` alias; it does not loosen the
 * production type.
 */
function makeDrizzleDatabase(): Database {
  return drizzle.mock({ schema }) as unknown as Database;
}

describe("createAuth", () => {
  it("constructs an instance without touching the database", () => {
    const config = getAuthConfig(fakeEnv());
    const db = makeDrizzleDatabase();

    const auth = createAuth(db, config);

    expect(auth.options.baseURL).toBe("http://localhost:3000");
    expect(auth.options.database).toBeTypeOf("function");
  });

  it("uses the supplied configuration instead of environment variables", () => {
    const config = getAuthConfig(
      fakeEnv({
        BETTER_AUTH_URL: "https://app.example.com/",
        BETTER_AUTH_SECRET: "configured-auth-secret-32-bytes-minimum",
      }),
    );

    // If the factory re-read process.env, it would pick up this value instead.
    const previous = process.env.BETTER_AUTH_SECRET;
    process.env.BETTER_AUTH_SECRET = "environment-secret";

    try {
      const auth = createAuth(makeDrizzleDatabase(), config);

      expect(auth.options.secret).toBe(
        "configured-auth-secret-32-bytes-minimum",
      );
      expect(auth.options.baseURL).toBe("https://app.example.com");
    } finally {
      if (previous === undefined) {
        delete process.env.BETTER_AUTH_SECRET;
      } else {
        process.env.BETTER_AUTH_SECRET = previous;
      }
    }
  });

  it("configures PostgreSQL with the auth schema and UUID generation", () => {
    const auth = createAuth(
      makeDrizzleDatabase(),
      getAuthConfig(fakeEnv()),
    );

    expect(auth.options.advanced?.database?.generateId).toBe("uuid");
    expect(auth.options.emailAndPassword?.enabled).toBe(true);
    expect(auth.options.telemetry?.enabled).toBe(false);
  });

  it("registers the google provider with explicit FRONTEND_URL redirectURI when credentials are configured", async () => {
    const config = getAuthConfig(
      fakeEnv({
        BETTER_AUTH_URL: "https://api.example.com",
        FRONTEND_URL: "https://app.example.com",
        MCP_RESOURCE_URL: "https://mcp.example.com",
        API_RESOURCE_URL: "https://api.example.com",
        GOOGLE_CLIENT_ID: "google-client-id",
        GOOGLE_CLIENT_SECRET: "google-client-secret",
      }),
    );

    const auth = createAuth(makeDrizzleDatabase(), config);
    const socialFactory = auth.options.socialProviders?.google;
    expect(typeof socialFactory).toBe("function");
    expect(await (socialFactory as () => Promise<unknown> | unknown)()).toEqual({
      clientId: "google-client-id",
      clientSecret: "google-client-secret",
      redirectURI: "https://app.example.com/api/auth/callback/google",
    });

    const context = await auth.$context;
    const googleProvider = context.socialProviders.find(
      (provider) => provider.id === "google",
    );
    expect(googleProvider).toBeDefined();

    const authUrl = await googleProvider!.createAuthorizationURL({
      state: "test-state",
      codeVerifier: "test-code-verifier",
      redirectURI: "https://api.example.com/api/auth/callback/google",
    });
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "https://app.example.com/api/auth/callback/google",
    );
  });

  it("registers no social provider when credentials are absent", async () => {
    const config = getAuthConfig(fakeEnv());

    expect(config.google).toBeNull();

    const auth = createAuth(makeDrizzleDatabase(), config);
    const context = await auth.$context;

    expect(context.socialProviders).toEqual([]);
  });

  it("wires the Drizzle adapter with pg provider and the auth schema", async () => {
    const auth = createAuth(makeDrizzleDatabase(), getAuthConfig(fakeEnv()));
    const context = await auth.$context;

    const adapterOptions = context.adapter.options as unknown as Record<
      string,
      unknown
    >;

    expect(adapterOptions.provider).toBe("pg");
    expect(adapterOptions.schemaName).toBe("auth");
  });

  it("fails early when the configuration is invalid", () => {
    expect(() =>
      getAuthConfig({
        NODE_ENV: "development",
        BETTER_AUTH_SECRET: "x",
        BETTER_AUTH_URL: "not-a-url",
      }),
    ).toThrow(/must be a valid absolute URL/);
  });

  it("configures Better Auth to use x-shadowapi-verified-ip and disables built-in rate limiting in favor of Express", async () => {
    const auth = createAuth(makeDrizzleDatabase(), getAuthConfig(fakeEnv()));
    const context = await auth.$context;

    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual([
      VERIFIED_CLIENT_IP_HEADER,
    ]);
    expect(auth.options.rateLimit?.enabled).toBe(false);
    expect(context.rateLimit.enabled).toBe(false);

    const verifiedHeaders = new Headers({
      [VERIFIED_CLIENT_IP_HEADER]: "203.0.113.77",
      "x-forwarded-for": "198.51.100.1",
    });
    expect(getIP(verifiedHeaders, auth.options)).toBe("203.0.113.77");

    // Raw X-Forwarded-For must be ignored even when x-shadowapi-verified-ip is absent.
    const spoofedOnlyHeaders = new Headers({
      "x-forwarded-for": "198.51.100.1",
    });
    expect(getIP(spoofedOnlyHeaders, auth.options)).not.toBe("198.51.100.1");
  });

  it("wires jwt, mcp (oauth-provider), and cimd in exact order with EdDSA, 9 scopes, and DCR disabled", () => {
    const config = getAuthConfig(
      fakeEnv({
        BETTER_AUTH_URL: "https://api.example.com",
        FRONTEND_URL: "https://app.example.com",
        MCP_RESOURCE_URL: "https://mcp.example.com",
        API_RESOURCE_URL: "https://api.example.com",
        AUTH_COOKIE_DOMAIN: ".example.com",
      }),
    );

    const auth = createAuth(makeDrizzleDatabase(), config);
    const plugins = auth.options.plugins ?? [];

    expect(plugins.map((p) => p.id)).toEqual(["jwt", "oauth-provider", "cimd"]);
    expect(auth.options.disabledPaths).toContain("/token");
    expect(auth.options.trustedOrigins).toEqual([
      "https://api.example.com",
      "https://app.example.com",
    ]);
    expect(auth.options.advanced?.crossSubDomainCookies).toEqual({
      enabled: true,
      domain: ".example.com",
    });

    const jwtPlugin = plugins[0] as { options?: { disableSettingJwtHeader?: boolean; jwks?: { keyPairConfig?: { alg?: string; crv?: string } }; jwt?: { issuer?: string } } };
    expect(jwtPlugin.options?.disableSettingJwtHeader).toBe(true);
    expect(jwtPlugin.options?.jwks?.keyPairConfig).toEqual({
      alg: "EdDSA",
      crv: "Ed25519",
    });
    expect(jwtPlugin.options?.jwt?.issuer).toBe("https://api.example.com");

    const oauthPlugin = plugins[1] as {
      options?: {
        scopes?: string[];
        allowDynamicClientRegistration?: boolean;
        allowUnauthenticatedClientRegistration?: boolean;
        resources?: Array<{ identifier?: string; accessTokenTtl?: number }>;
      };
    };
    expect(oauthPlugin.options?.allowDynamicClientRegistration).toBe(false);
    expect(oauthPlugin.options?.allowUnauthenticatedClientRegistration).toBe(false);
    expect(oauthPlugin.options?.scopes).toEqual([...SHADOWAPI_OAUTH_SCOPES]);
    expect(oauthPlugin.options?.scopes).not.toContain("openid");
    expect(oauthPlugin.options?.scopes).not.toContain("offline_access");
    expect(oauthPlugin.options?.resources).toEqual([
      {
        identifier: "https://mcp.example.com",
        name: "ShadowAPI MCP",
        accessTokenTtl: 600,
      },
      {
        identifier: "https://api.example.com",
        name: "ShadowAPI REST API",
        accessTokenTtl: 60,
      },
    ]);
  });
});