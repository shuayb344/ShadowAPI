import { describe, expect, it } from "vitest";
import { getMcpConfig, McpConfigError } from "./config.js";

const VALID_SECRET = "a-very-secure-mcp-service-secret-0123456789";

function createProdEnv(
  overrides: Record<string, string | undefined> = {},
): Record<string, string | undefined> {
  return {
    NODE_ENV: "production",
    PORT: "8080",
    LOG_LEVEL: "info",
    MCP_RESOURCE_URL: "https://mcp.shadowapi.com",
    API_BASE_URL: "https://api.shadowapi.com",
    API_RESOURCE_URL: "https://api.shadowapi.com",
    OAUTH_ISSUER_URL: "https://api.shadowapi.com",
    OAUTH_JWKS_URL: "https://api.shadowapi.com/api/auth/jwks",
    OAUTH_TOKEN_ENDPOINT: "https://api.shadowapi.com/api/auth/oauth2/token",
    MCP_SERVICE_CLIENT_ID: "shadowapi-mcp-service",
    MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
    ...overrides,
  };
}

describe("getMcpConfig", () => {
  it("parses a valid development configuration with sensible defaults and freezes the result", () => {
    const config = getMcpConfig({ NODE_ENV: "development" });

    expect(config).toEqual({
      nodeEnv: "development",
      port: 3002,
      logLevel: "info",
      mcpResourceUrl: "http://localhost:3002",
      apiBaseUrl: "http://127.0.0.1:3001",
      apiResourceUrl: "http://127.0.0.1:3001",
      oauthIssuerUrl: "http://localhost:3000",
      oauthJwksUrl: "http://127.0.0.1:3001/api/auth/jwks",
      oauthTokenEndpoint: "http://127.0.0.1:3001/api/auth/oauth2/token",
      serviceClient: null,
      trustProxyHops: 0,
      maxBodyBytes: 4_194_304,
      ipRateLimit: {
        windowMs: 60_000,
        maxRequests: 120,
      },
      userRateLimit: {
        windowMs: 60_000,
        maxRequests: 300,
      },
    });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("parses a valid production configuration and freezes nested serviceClient", () => {
    const config = getMcpConfig(createProdEnv());

    expect(config).toEqual({
      nodeEnv: "production",
      port: 8080,
      logLevel: "info",
      mcpResourceUrl: "https://mcp.shadowapi.com",
      apiBaseUrl: "https://api.shadowapi.com",
      apiResourceUrl: "https://api.shadowapi.com",
      oauthIssuerUrl: "https://api.shadowapi.com",
      oauthJwksUrl: "https://api.shadowapi.com/api/auth/jwks",
      oauthTokenEndpoint: "https://api.shadowapi.com/api/auth/oauth2/token",
      serviceClient: {
        clientId: "shadowapi-mcp-service",
        clientSecret: VALID_SECRET,
      },
      trustProxyHops: 0,
      maxBodyBytes: 4_194_304,
      ipRateLimit: {
        windowMs: 60_000,
        maxRequests: 120,
      },
      userRateLimit: {
        windowMs: 60_000,
        maxRequests: 300,
      },
    });
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.serviceClient)).toBe(true);
  });

  it("rejects missing or invalid NODE_ENV", () => {
    expect(() => getMcpConfig({})).toThrow(McpConfigError);
    expect(() => getMcpConfig({ NODE_ENV: "staging" })).toThrow(McpConfigError);
  });

  it("requires all production URLs and service credentials when NODE_ENV=production", () => {
    const requiredVars = [
      "MCP_RESOURCE_URL",
      "API_BASE_URL",
      "API_RESOURCE_URL",
      "OAUTH_ISSUER_URL",
      "OAUTH_JWKS_URL",
      "OAUTH_TOKEN_ENDPOINT",
      "MCP_SERVICE_CLIENT_ID",
      "MCP_SERVICE_CLIENT_SECRET",
    ] as const;

    for (const key of requiredVars) {
      expect(() =>
        getMcpConfig(createProdEnv({ [key]: undefined })),
      ).toThrow(McpConfigError);
    }
  });

  it("rejects invalid or non-HTTP(S) URLs", () => {
    for (const badUrl of ["not-a-url", "ftp://mcp.shadowapi.com", "/relative/path", ""]) {
      expect(() =>
        getMcpConfig({ NODE_ENV: "development", MCP_RESOURCE_URL: badUrl }),
      ).toThrow(McpConfigError);
    }
  });

  it("rejects HTTP URLs in production", () => {
    const urlVars = [
      "MCP_RESOURCE_URL",
      "API_BASE_URL",
      "API_RESOURCE_URL",
      "OAUTH_ISSUER_URL",
      "OAUTH_JWKS_URL",
      "OAUTH_TOKEN_ENDPOINT",
    ] as const;

    for (const key of urlVars) {
      expect(() =>
        getMcpConfig(
          createProdEnv({
            [key]: "http://mcp.shadowapi.com/path",
          }),
        ),
      ).toThrow(McpConfigError);
    }
  });

  it("rejects URLs with embedded credentials", () => {
    expect(() =>
      getMcpConfig(
        createProdEnv({
          API_BASE_URL: "https://user:pass@api.shadowapi.com",
        }),
      ),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig(
        createProdEnv({
          OAUTH_JWKS_URL: "https://token@api.shadowapi.com/api/auth/jwks",
        }),
      ),
    ).toThrow(McpConfigError);
  });

  it("rejects URLs with fragments or query parameters", () => {
    expect(() =>
      getMcpConfig(
        createProdEnv({
          MCP_RESOURCE_URL: "https://mcp.shadowapi.com?foo=bar",
        }),
      ),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig(
        createProdEnv({
          API_RESOURCE_URL: "https://api.shadowapi.com#section",
        }),
      ),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig(
        createProdEnv({
          OAUTH_TOKEN_ENDPOINT: "https://api.shadowapi.com/oauth/token?",
        }),
      ),
    ).toThrow(McpConfigError);
  });

  it("requires non-root paths for OAUTH_JWKS_URL and OAUTH_TOKEN_ENDPOINT", () => {
    expect(() =>
      getMcpConfig(
        createProdEnv({
          OAUTH_JWKS_URL: "https://api.shadowapi.com",
        }),
      ),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig(
        createProdEnv({
          OAUTH_TOKEN_ENDPOINT: "https://api.shadowapi.com/",
        }),
      ),
    ).toThrow(McpConfigError);
  });

  it("rejects invalid ports", () => {
    for (const badPort of ["", "   ", "0", "65536", "-1", "3002.5", "3002abc", "abc"]) {
      expect(() =>
        getMcpConfig({ NODE_ENV: "development", PORT: badPort }),
      ).toThrow(McpConfigError);
    }
  });

  it("accepts valid ports and rejects invalid log levels", () => {
    expect(
      getMcpConfig({ NODE_ENV: "development", PORT: "4000", LOG_LEVEL: "debug" }),
    ).toMatchObject({
      port: 4000,
      logLevel: "debug",
    });

    for (const badLevel of ["", "trace", "verbose", "INFO", "fatal"]) {
      expect(() =>
        getMcpConfig({ NODE_ENV: "development", LOG_LEVEL: badLevel }),
      ).toThrow(McpConfigError);
    }
  });

  it("requires MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET together", () => {
    expect(() =>
      getMcpConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
      }),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_ID: "shadowapi-mcp-service",
      }),
    ).toThrow(McpConfigError);
  });

  it("rejects invalid MCP_SERVICE_CLIENT_ID values", () => {
    const invalidIds = [
      "service:client",
      "https://mcp.shadowapi.com/client",
      "shadowapi mcp service",
      " shadowapi-mcp-service",
      "a".repeat(129),
    ];

    for (const badId of invalidIds) {
      expect(() =>
        getMcpConfig(createProdEnv({ MCP_SERVICE_CLIENT_ID: badId })),
      ).toThrow(McpConfigError);
    }
  });

  it("rejects weak, whitespace-padded, and placeholder secrets (case-insensitively)", () => {
    const invalidSecrets = [
      "short-secret",
      ` ${VALID_SECRET}`,
      `${VALID_SECRET} `,
      "replace-with-a-random-secret",
      "REPLACE-WITH-A-RANDOM-SECRET",
      "better-auth-secret-12345678901234567890",
      "Better-Auth-Secret-12345678901234567890",
    ];

    for (const badSecret of invalidSecrets) {
      expect(() =>
        getMcpConfig(createProdEnv({ MCP_SERVICE_CLIENT_SECRET: badSecret })),
      ).toThrow(McpConfigError);
    }
  });

  it("validates secret minimum length using UTF-8 byte length", () => {
    const thirtyTwoByteSecret = "é".repeat(16); // 16 JS chars, 32 UTF-8 bytes
    const thirtyByteSecret = "é".repeat(15); // 15 JS chars, 30 UTF-8 bytes

    const config = getMcpConfig(
      createProdEnv({ MCP_SERVICE_CLIENT_SECRET: thirtyTwoByteSecret }),
    );
    expect(config.serviceClient?.clientSecret).toBe(thirtyTwoByteSecret);

    expect(() =>
      getMcpConfig(
        createProdEnv({ MCP_SERVICE_CLIENT_SECRET: thirtyByteSecret }),
      ),
    ).toThrow(McpConfigError);
  });

  it("never exposes secret values in validation error messages", () => {
    const shortSecret = "super-sensitive-short-secret";
    const paddedSecret = ` ${VALID_SECRET}`;

    for (const candidate of [shortSecret, paddedSecret, "replace-with-a-random-secret"]) {
      let caughtError: unknown;
      try {
        getMcpConfig(createProdEnv({ MCP_SERVICE_CLIENT_SECRET: candidate }));
      } catch (err) {
        caughtError = err;
      }
      expect(caughtError).toBeInstanceOf(McpConfigError);
      expect((caughtError as Error).message).not.toContain(candidate);
      expect((caughtError as Error).message).not.toContain(VALID_SECRET);
    }
  });

  it("enforces origin-only resource URLs while normalizing trailing slashes and preserving endpoint paths", () => {
    expect(() =>
      getMcpConfig(
        createProdEnv({
          MCP_RESOURCE_URL: "https://mcp.shadowapi.com/mcp",
        }),
      ),
    ).toThrow(McpConfigError);

    expect(() =>
      getMcpConfig(
        createProdEnv({
          API_RESOURCE_URL: "https://api.shadowapi.com/v1",
        }),
      ),
    ).toThrow(McpConfigError);

    const config = getMcpConfig(
      createProdEnv({
        MCP_RESOURCE_URL: "https://mcp.shadowapi.com/",
        API_RESOURCE_URL: "https://api.shadowapi.com/",
        API_BASE_URL: "https://api.shadowapi.com/proxy/",
        OAUTH_ISSUER_URL: "https://api.shadowapi.com/",
        OAUTH_JWKS_URL: "https://api.shadowapi.com/api/auth/jwks/",
        OAUTH_TOKEN_ENDPOINT: "https://api.shadowapi.com/api/auth/oauth2/token/",
      }),
    );

    expect(config.mcpResourceUrl).toBe("https://mcp.shadowapi.com");
    expect(config.apiResourceUrl).toBe("https://api.shadowapi.com");
    expect(config.apiBaseUrl).toBe("https://api.shadowapi.com/proxy");
    expect(config.oauthIssuerUrl).toBe("https://api.shadowapi.com");
    expect(config.oauthJwksUrl).toBe("https://api.shadowapi.com/api/auth/jwks");
    expect(config.oauthTokenEndpoint).toBe(
      "https://api.shadowapi.com/api/auth/oauth2/token",
    );
  });
});
