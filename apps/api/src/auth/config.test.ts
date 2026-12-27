import { describe, expect, it } from "vitest";

import {
  DEFAULT_MCP_SERVICE_CLIENT_ID,
  getAuthConfig,
  getMcpServiceClientConfig,
} from "./config.js";

const VALID_SECRET = "0123456789abcdef0123456789abcdef";

const validEnv = {
  NODE_ENV: "development",
  BETTER_AUTH_URL: "http://localhost:3000",
  BETTER_AUTH_SECRET: VALID_SECRET,
};

function env(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { NODE_ENV: "development", ...overrides };
}

describe("getAuthConfig", () => {
  it("returns the validated configuration", () => {
    const config = getAuthConfig(env(validEnv));

    expect(config).toEqual({
      baseUrl: "http://localhost:3000",
      secret: VALID_SECRET,
      google: null,
      oauth: {
        frontendUrl: "http://localhost:3000",
        mcpResourceUrl: "http://localhost:3002",
        apiResourceUrl: "http://localhost:3000",
        cookieDomain: null,
        mcpAccessTokenExpiresIn: 600,
        apiAccessTokenExpiresIn: 60,
      },
    });
  });

  it("normalizes a trailing slash to the origin", () => {
    expect(
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: "https://app.example.com/" }))
        .baseUrl,
    ).toBe("https://app.example.com");
  });

  it("accepts https origins", () => {
    expect(
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "https://shadowapi.example.com" }),
      ).baseUrl,
    ).toBe("https://shadowapi.example.com");
  });

  it("throws when the URL is missing", () => {
    expect(() =>
      getAuthConfig(env({ BETTER_AUTH_SECRET: validEnv.BETTER_AUTH_SECRET })),
    ).toThrow(/BETTER_AUTH_URL is not set/);
  });

  it("throws when the URL is blank", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: "   " })),
    ).toThrow(/BETTER_AUTH_URL is not set/);
  });

  it("throws when the URL is malformed", () => {
    for (const value of ["not a url", "://nope", "http://"]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must be a valid absolute URL/);
    }
  });

  it("throws when the protocol is not http or https", () => {
    for (const value of [
      "postgres://localhost:5432/auth",
      "ftp://localhost:3000",
      "ws://localhost:3000",
    ]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must use the http or https protocol/);
    }
  });

  it("rejects a URL with a path", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000/api/auth" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must be an origin without a path/);
  });

  it("rejects a URL with credentials", () => {
    for (const value of [
      "http://user:password@localhost:3000",
      "http://user@localhost:3000",
    ]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, BETTER_AUTH_URL: value })),
      ).toThrow(/BETTER_AUTH_URL must not include credentials/);
    }
  });

  it("rejects a URL with a query string or fragment", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000?next=/" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must not include a query string/);

    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_URL: "http://localhost:3000#fragment" }),
      ),
    ).toThrow(/BETTER_AUTH_URL must not include a fragment/);
  });

  it("throws when the secret is missing", () => {
    expect(() =>
      getAuthConfig(env({ BETTER_AUTH_URL: validEnv.BETTER_AUTH_URL })),
    ).toThrow(/BETTER_AUTH_SECRET is not set/);
  });

  it("throws when the secret is blank", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: "   " })),
    ).toThrow(/BETTER_AUTH_SECRET is not set/);
  });

  it("never includes the secret value in an error message", () => {
    const secret = "super-secret-value-that-must-not-leak";

    // Valid URL and secret, with only GOOGLE_CLIENT_ID present. This reaches the
    // Google credential check after the secret has already been read and then
    // throws the expected Google configuration error.
    const thrown = catchError(() =>
      getAuthConfig(
        env({
          BETTER_AUTH_URL: "http://localhost:3000",
          BETTER_AUTH_SECRET: secret,
          GOOGLE_CLIENT_ID: "client-id",
        }),
      ),
    );

    expect(thrown.message).toContain(
      "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together",
    );
    expect(thrown.message).not.toContain(secret);
  });

  /**
   * Captures the first thrown `Error` from an action, or throws if the action
   * completes without throwing or throws a non-`Error` value.
   */
  function catchError(action: () => void): Error {
    try {
      action();
    } catch (error) {
      if (error instanceof Error) {
        return error;
      }
      throw error;
    }
    throw new Error("expected an error to be thrown");
  }

  it("accepts the configuration when both Google credentials are absent", () => {
    expect(getAuthConfig(env(validEnv)).google).toBeNull();
  });

  it("throws when only the Google client ID is present", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, GOOGLE_CLIENT_ID: "client-id" })),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("throws when only the Google client secret is present", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, GOOGLE_CLIENT_SECRET: "client-secret" })),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("throws when one Google credential is blank and the other is set", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, GOOGLE_CLIENT_ID: "  ", GOOGLE_CLIENT_SECRET: "secret" }),
      ),
    ).toThrow(
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together/,
    );
  });

  it("accepts both Google credentials", () => {
    expect(
      getAuthConfig(
        env({
          ...validEnv,
          GOOGLE_CLIENT_ID: "google-client-id",
          GOOGLE_CLIENT_SECRET: "google-client-secret",
        }),
      ).google,
    ).toEqual({
      clientId: "google-client-id",
      clientSecret: "google-client-secret",
    });
  });

  it("trims surrounding whitespace in the URL and Google credentials", () => {
    const config = getAuthConfig(
      env({
        BETTER_AUTH_SECRET: VALID_SECRET,
        BETTER_AUTH_URL: "  http://localhost:3000  ",
        GOOGLE_CLIENT_ID: "  google-id  ",
        GOOGLE_CLIENT_SECRET: "  google-secret  ",
      }),
    );

    expect(config.baseUrl).toBe("http://localhost:3000");
    expect(config.secret).toBe(VALID_SECRET);
    expect(config.google).toEqual({
      clientId: "google-id",
      clientSecret: "google-secret",
    });
  });

  it("rejects a secret shorter than 32 UTF-8 bytes", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: VALID_SECRET.slice(0, 31) })),
    ).toThrow(/BETTER_AUTH_SECRET must be at least 32 UTF-8 bytes/);
  });

  it("measures the secret in UTF-8 bytes at the 31/32-byte boundary", () => {
    const secret31 = "a" + "é".repeat(15);
    const secret32 = "aa" + "é".repeat(15);

    expect(new TextEncoder().encode(secret31).byteLength).toBe(31);
    expect(new TextEncoder().encode(secret32).byteLength).toBe(32);

    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: secret31 })),
    ).toThrow(/BETTER_AUTH_SECRET must be at least 32 UTF-8 bytes/);

    expect(
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: secret32 })).secret,
    ).toBe(secret32);
  });

  it("rejects a known example placeholder secret", () => {
    expect(() =>
      getAuthConfig(
        env({ ...validEnv, BETTER_AUTH_SECRET: "replace-with-a-random-secret" }),
      ),
    ).toThrow(/BETTER_AUTH_SECRET must not use an example placeholder/);

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_SECRET: "better-auth-secret-12345678901234567890",
        }),
      ),
    ).toThrow(/BETTER_AUTH_SECRET must not use an example placeholder/);
  });

  it("rejects surrounding whitespace in the secret instead of trimming it", () => {
    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: ` ${VALID_SECRET}` })),
    ).toThrow(/BETTER_AUTH_SECRET must not have leading or trailing whitespace/);

    expect(() =>
      getAuthConfig(env({ ...validEnv, BETTER_AUTH_SECRET: `${VALID_SECRET} ` })),
    ).toThrow(/BETTER_AUTH_SECRET must not have leading or trailing whitespace/);
  });

  it("rejects an HTTP URL in production", () => {
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          NODE_ENV: "production",
          BETTER_AUTH_URL: "http://localhost:3000",
        }),
      ),
    ).toThrow(/BETTER_AUTH_URL must use https in production/);
  });

  it("accepts an HTTPS origin in production", () => {
    const config = getAuthConfig(
      env({
        ...validEnv,
        NODE_ENV: "production",
        BETTER_AUTH_URL: "https://api.example.com",
        FRONTEND_URL: "https://app.example.com",
        MCP_RESOURCE_URL: "https://mcp.example.com",
        API_RESOURCE_URL: "https://api.example.com",
        AUTH_COOKIE_DOMAIN: ".example.com",
      }),
    );
    expect(config.baseUrl).toBe("https://api.example.com");
    expect(config.oauth).toEqual({
      frontendUrl: "https://app.example.com",
      mcpResourceUrl: "https://mcp.example.com",
      apiResourceUrl: "https://api.example.com",
      cookieDomain: ".example.com",
      mcpAccessTokenExpiresIn: 600,
      apiAccessTokenExpiresIn: 60,
    });
  });

  it("requires FRONTEND_URL, MCP_RESOURCE_URL, and API_RESOURCE_URL in production", () => {
    const baseProd = {
      ...validEnv,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://api.example.com",
      FRONTEND_URL: "https://app.example.com",
      MCP_RESOURCE_URL: "https://mcp.example.com",
      API_RESOURCE_URL: "https://api.example.com",
    };

    for (const missingKey of [
      "FRONTEND_URL",
      "MCP_RESOURCE_URL",
      "API_RESOURCE_URL",
    ] as const) {
      const copy = { ...baseProd };
      delete copy[missingKey];
      expect(() => getAuthConfig(env(copy))).toThrow(
        new RegExp(`${missingKey} is not set`),
      );
    }
  });

  it("rejects non-loopback HTTP MCP_RESOURCE_URL and invalid AUTH_COOKIE_DOMAIN", () => {
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          MCP_RESOURCE_URL: "http://mcp.example.com",
        }),
      ),
    ).toThrow(/MCP_RESOURCE_URL must use https/);

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          AUTH_COOKIE_DOMAIN: "https://shadowapi.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a bare domain/);

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          NODE_ENV: "production",
          BETTER_AUTH_URL: "https://api.example.com",
          FRONTEND_URL: "https://app.example.com",
          MCP_RESOURCE_URL: "https://mcp.example.com",
          API_RESOURCE_URL: "https://api.example.com",
          AUTH_COOKIE_DOMAIN: "127.0.0.1",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must not be localhost or an IP address/);
  });

  it("allows an endpoint path on MCP_RESOURCE_URL with trailing-slash normalization while keeping API_RESOURCE_URL origin-only", () => {
    const config = getAuthConfig(
      env({
        ...validEnv,
        NODE_ENV: "production",
        BETTER_AUTH_URL: "https://api.example.com",
        FRONTEND_URL: "https://app.example.com",
        MCP_RESOURCE_URL: "https://mcp.example.com/mcp/",
        API_RESOURCE_URL: "https://api.example.com/",
      }),
    );
    expect(config.oauth?.mcpResourceUrl).toBe("https://mcp.example.com/mcp");
    expect(config.oauth?.apiResourceUrl).toBe("https://api.example.com");

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          API_RESOURCE_URL: "https://api.example.com/v1",
        }),
      ),
    ).toThrow(/API_RESOURCE_URL must be an origin without a path/);

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          MCP_RESOURCE_URL: "https://mcp.example.com/mcp?foo=bar",
        }),
      ),
    ).toThrow(/MCP_RESOURCE_URL must not include a query string/);
  });

  it("validates MCP_ACCESS_TOKEN_EXPIRES_IN bounds (300..900)", () => {
    expect(
      getAuthConfig(env({ ...validEnv, MCP_ACCESS_TOKEN_EXPIRES_IN: "900" }))
        .oauth?.mcpAccessTokenExpiresIn,
    ).toBe(900);

    for (const invalid of ["299", "901", "abc"]) {
      expect(() =>
        getAuthConfig(env({ ...validEnv, MCP_ACCESS_TOKEN_EXPIRES_IN: invalid })),
      ).toThrow(/MCP_ACCESS_TOKEN_EXPIRES_IN must be an integer between 300 and 900/);
    }
  });

  it("does not require a database connection", () => {
    // This module reads only the provided environment object; passing one
    // explicitly proves no process environment or connection is involved.
    expect(getAuthConfig(env(validEnv)).baseUrl).toBe("http://localhost:3000");
  });

  it("validates AUTH_COOKIE_DOMAIN as a true parent domain of both BETTER_AUTH_URL and FRONTEND_URL", () => {
    const validWithLeadingDot = getAuthConfig(
      env({
        ...validEnv,
        NODE_ENV: "production",
        BETTER_AUTH_URL: "https://api.shadowapi.com",
        FRONTEND_URL: "https://app.shadowapi.com",
        MCP_RESOURCE_URL: "https://mcp.shadowapi.com",
        API_RESOURCE_URL: "https://api.shadowapi.com",
        AUTH_COOKIE_DOMAIN: ".SHADOWAPI.COM",
      }),
    );
    expect(validWithLeadingDot.oauth?.cookieDomain).toBe(".shadowapi.com");

    const validWithoutLeadingDot = getAuthConfig(
      env({
        ...validEnv,
        BETTER_AUTH_URL: "https://api.shadowapi.com",
        FRONTEND_URL: "https://shadowapi.com",
        AUTH_COOKIE_DOMAIN: "shadowapi.com",
      }),
    );
    expect(validWithoutLeadingDot.oauth?.cookieDomain).toBe("shadowapi.com");

    // Unrelated domain
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_URL: "https://api.shadowapi.com",
          FRONTEND_URL: "https://app.shadowapi.com",
          AUTH_COOKIE_DOMAIN: ".other.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a parent domain of both/);

    // Matches only BETTER_AUTH_URL, not FRONTEND_URL
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_URL: "https://api.shadowapi.com",
          FRONTEND_URL: "https://app.other.com",
          AUTH_COOKIE_DOMAIN: ".shadowapi.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a parent domain of both/);

    // Matches only FRONTEND_URL, not BETTER_AUTH_URL
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_URL: "https://api.other.com",
          FRONTEND_URL: "https://app.shadowapi.com",
          AUTH_COOKIE_DOMAIN: ".shadowapi.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a parent domain of both/);

    // Rejects lookalike / suffix-spoofing hostnames
    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_URL: "https://shadowapi.com.attacker.example",
          FRONTEND_URL: "https://app.shadowapi.com",
          AUTH_COOKIE_DOMAIN: ".shadowapi.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a parent domain of both/);

    expect(() =>
      getAuthConfig(
        env({
          ...validEnv,
          BETTER_AUTH_URL: "https://evilshadowapi.com",
          FRONTEND_URL: "https://app.shadowapi.com",
          AUTH_COOKIE_DOMAIN: "shadowapi.com",
        }),
      ),
    ).toThrow(/AUTH_COOKIE_DOMAIN must be a parent domain of both/);
  });
});

describe("getMcpServiceClientConfig", () => {
  it("returns null in development and test when both variables are unset", () => {
    expect(getMcpServiceClientConfig({ NODE_ENV: "development" })).toBeNull();
    expect(getMcpServiceClientConfig({ NODE_ENV: "test" })).toBeNull();
  });

  it("requires both variables in production", () => {
    expect(() =>
      getMcpServiceClientConfig({ NODE_ENV: "production" }),
    ).toThrow(/MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET are required in production/);
  });

  it("throws when only one variable is configured", () => {
    expect(() =>
      getMcpServiceClientConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_ID: DEFAULT_MCP_SERVICE_CLIENT_ID,
      }),
    ).toThrow(/MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET must be set together/);

    expect(() =>
      getMcpServiceClientConfig({
        NODE_ENV: "test",
        MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
      }),
    ).toThrow(/MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET must be set together/);
  });

  it("returns validated configuration when both variables are set", () => {
    expect(
      getMcpServiceClientConfig({
        NODE_ENV: "production",
        MCP_SERVICE_CLIENT_ID: DEFAULT_MCP_SERVICE_CLIENT_ID,
        MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
      }),
    ).toEqual({
      clientId: DEFAULT_MCP_SERVICE_CLIENT_ID,
      clientSecret: VALID_SECRET,
    });
  });

  it("rejects placeholder, short, or whitespace-padded secrets without echoing the secret", () => {
    const shortSecret = "too-short-secret";
    expect(() =>
      getMcpServiceClientConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_ID: DEFAULT_MCP_SERVICE_CLIENT_ID,
        MCP_SERVICE_CLIENT_SECRET: shortSecret,
      }),
    ).toThrow(/MCP_SERVICE_CLIENT_SECRET must be at least 32 UTF-8 bytes/);

    expect(() =>
      getMcpServiceClientConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_ID: DEFAULT_MCP_SERVICE_CLIENT_ID,
        MCP_SERVICE_CLIENT_SECRET: "replace-with-a-random-secret",
      }),
    ).toThrow(/MCP_SERVICE_CLIENT_SECRET must not use an example placeholder/);

    expect(() =>
      getMcpServiceClientConfig({
        NODE_ENV: "development",
        MCP_SERVICE_CLIENT_ID: DEFAULT_MCP_SERVICE_CLIENT_ID,
        MCP_SERVICE_CLIENT_SECRET: ` ${VALID_SECRET} `,
      }),
    ).toThrow(/MCP_SERVICE_CLIENT_SECRET must not have leading or trailing whitespace/);
  });

  it("accepts valid clientId identifiers and rejects invalid formats", () => {
    for (const validId of [
      DEFAULT_MCP_SERVICE_CLIENT_ID,
      "mcp.service_01-prod",
      "A",
    ]) {
      expect(
        getMcpServiceClientConfig({
          NODE_ENV: "development",
          MCP_SERVICE_CLIENT_ID: validId,
          MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
        }),
      ).toEqual({
        clientId: validId,
        clientSecret: VALID_SECRET,
      });
    }

    for (const emptyId of ["", "   "]) {
      expect(() =>
        getMcpServiceClientConfig({
          NODE_ENV: "development",
          MCP_SERVICE_CLIENT_ID: emptyId,
          MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
        }),
      ).toThrow(/MCP_SERVICE_CLIENT_ID and MCP_SERVICE_CLIENT_SECRET must be set together/);
    }

    for (const invalidId of [
      "bad client id",
      "client:with:colon",
      "https://mcp.example.com/client.json",
      "a".repeat(129),
    ]) {
      expect(() =>
        getMcpServiceClientConfig({
          NODE_ENV: "development",
          MCP_SERVICE_CLIENT_ID: invalidId,
          MCP_SERVICE_CLIENT_SECRET: VALID_SECRET,
        }),
      ).toThrow(/MCP_SERVICE_CLIENT_ID must be 1-128 characters matching \[A-Za-z0-9._-\]\+/);
    }
  });
});
