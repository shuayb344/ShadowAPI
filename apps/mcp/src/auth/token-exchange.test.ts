import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ShadowApiError } from "../api/errors.js";
import type { McpConfig } from "../config.js";
import {
  encodeBasicAuthCredentials,
  exchangeMcpTokenForApiToken,
  RFC8693_ACCESS_TOKEN_TYPE,
  RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
} from "./token-exchange.js";

function createTestConfig(
  overrides: Partial<
    Pick<McpConfig, "oauthTokenEndpoint" | "apiResourceUrl" | "serviceClient">
  > = {},
): Pick<McpConfig, "oauthTokenEndpoint" | "apiResourceUrl" | "serviceClient"> {
  return {
    oauthTokenEndpoint: "http://127.0.0.1:3001/api/auth/oauth2/token",
    apiResourceUrl: "http://127.0.0.1:3001",
    serviceClient: {
      clientId: "shadowapi-mcp-service",
      clientSecret: "super-secret-value-at-least-32-bytes!!",
    },
    ...overrides,
  };
}

function decodeFormUrlValue(value: string): string {
  const decoded = new URLSearchParams(`v=${value}`).get("v");
  if (decoded === null) {
    throw new Error("Failed to form-URL-decode value");
  }
  return decoded;
}

function decodeRfc6749BasicHeader(header: string): {
  clientId: string;
  clientSecret: string;
} {
  const match = /^Basic (.+)$/.exec(header);
  if (!match) {
    throw new Error("Not a Basic header");
  }
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const idx = decoded.indexOf(":");
  if (idx === -1) {
    throw new Error("Missing colon separator");
  }
  return {
    clientId: decodeFormUrlValue(decoded.slice(0, idx)),
    clientSecret: decodeFormUrlValue(decoded.slice(idx + 1)),
  };
}

describe("encodeBasicAuthCredentials", () => {
  it("encodes client_id and client_secret per RFC 6749 §2.3.1", () => {
    const clientId = "shadowapi-mcp-service";
    const clientSecret = "secret+with%reserved&chars=and:slashes/and spaces";
    const header = encodeBasicAuthCredentials(clientId, clientSecret);

    expect(header.startsWith("Basic ")).toBe(true);
    expect(decodeRfc6749BasicHeader(header)).toEqual({
      clientId,
      clientSecret,
    });
  });

  it("handles secrets containing +, %, &, =, :, /, and spaces without corruption", () => {
    const secrets = [
      "a+b+c+d+e+f+g+h+i+j+k+l+m+n+o+p+q+r",
      "100%25+ready&valid=true:port/path with spaces",
      "raw/slash+plus=equals:colon&amp%pct space!",
    ];

    for (const secret of secrets) {
      const header = encodeBasicAuthCredentials("client_id+test", secret);
      const rawDecoded = Buffer.from(
        header.slice("Basic ".length),
        "base64",
      ).toString("utf8");

      // Plus must be percent-encoded as %2B so form-URL-decoding does not turn it into a space.
      if (secret.includes("+")) {
        expect(rawDecoded).toContain("%2B");
      }
      expect(decodeRfc6749BasicHeader(header)).toEqual({
        clientId: "client_id+test",
        clientSecret: secret,
      });
    }
  });

  it("rejects empty client ID or secret", () => {
    expect(() => encodeBasicAuthCredentials("", "secret")).toThrow(
      ShadowApiError,
    );
    expect(() => encodeBasicAuthCredentials("client", "")).toThrow(
      ShadowApiError,
    );
  });
});

describe("exchangeMcpTokenForApiToken", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections();
          }),
      ),
    );
  });

  it("sends RFC 8693 form request with Basic auth and parses a valid 200 response", async () => {
    const subjectToken = "eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJ1c2VyIn0.sig";
    const apiToken = "eyJhbGciOiJFZERTQSJ9.eyJhdWQiOiJhcGkifQ.apisig";
    const clientSecret = "secret+with%reserved&chars=and:slashes/and spaces";

    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          access_token: apiToken,
          token_type: "Bearer",
          expires_in: 60,
          scope: "projects:read endpoints:read",
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
            "x-request-id": "req-123",
          },
        },
      );
    };

    const result = await exchangeMcpTokenForApiToken(
      {
        subjectToken,
        scopes: ["projects:read", "endpoints:read"],
        requestId: "req-123",
      },
      createTestConfig({
        serviceClient: {
          clientId: "shadowapi-mcp-service",
          clientSecret,
        },
      }),
      { fetchImpl: mockFetch },
    );

    expect(capturedUrl).toBe("http://127.0.0.1:3001/api/auth/oauth2/token");
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.redirect).toBe("error");

    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(headers["X-Request-Id"]).toBe("req-123");
    expect(decodeRfc6749BasicHeader(headers.Authorization!)).toEqual({
      clientId: "shadowapi-mcp-service",
      clientSecret,
    });

    const bodyParams = new URLSearchParams(String(capturedInit?.body));
    expect(bodyParams.get("grant_type")).toBe(RFC8693_TOKEN_EXCHANGE_GRANT_TYPE);
    expect(bodyParams.get("subject_token")).toBe(subjectToken);
    expect(bodyParams.get("subject_token_type")).toBe(RFC8693_ACCESS_TOKEN_TYPE);
    expect(bodyParams.get("resource")).toBe("http://127.0.0.1:3001");
    expect(bodyParams.get("scope")).toBe("projects:read endpoints:read");
    expect(bodyParams.has("actor_token")).toBe(false);
    expect(bodyParams.has("actor_token_type")).toBe(false);

    expect(result).toEqual({
      accessToken: apiToken,
      tokenType: "Bearer",
      expiresIn: 60,
      scopes: ["projects:read", "endpoints:read"],
    });
  });

  it("rejects unapproved scopes such as openid or offline_access", async () => {
    await expect(
      exchangeMcpTokenForApiToken(
        { subjectToken: "mcp-token", scopes: ["openid"] },
        createTestConfig(),
      ),
    ).rejects.toMatchObject({
      code: "insufficient_scope",
    });

    await expect(
      exchangeMcpTokenForApiToken(
        { subjectToken: "mcp-token", scopes: ["offline_access"] },
        createTestConfig(),
      ),
    ).rejects.toMatchObject({
      code: "insufficient_scope",
    });
  });

  it("fails with configuration_error when serviceClient is null", async () => {
    await expect(
      exchangeMcpTokenForApiToken(
        { subjectToken: "mcp-token", scopes: ["projects:read"] },
        createTestConfig({ serviceClient: null }),
      ),
    ).rejects.toMatchObject({
      code: "configuration_error",
    });
  });

  it("rejects malformed JSON and unexpected response payloads safely", async () => {
    const cases = [
      "not-json",
      JSON.stringify({ token_type: "Bearer", expires_in: 60, scope: "projects:read" }),
      JSON.stringify({
        access_token: "tok",
        token_type: "DPoP",
        expires_in: 60,
        scope: "projects:read",
      }),
      JSON.stringify({
        access_token: "tok",
        token_type: "Bearer",
        expires_in: 0,
        scope: "projects:read",
      }),
      JSON.stringify({
        access_token: "tok",
        token_type: "Bearer",
        expires_in: 60,
        scope: "openid",
      }),
    ];

    for (const body of cases) {
      const mockFetch: typeof fetch = async () =>
        new Response(body, { status: 200 });

      await expect(
        exchangeMcpTokenForApiToken(
          { subjectToken: "mcp-token", scopes: ["projects:read"] },
          createTestConfig(),
          { fetchImpl: mockFetch },
        ),
      ).rejects.toMatchObject({
        code: "malformed_response",
        status: 200,
      });
    }
  });

  it("maps OAuth error responses and distinguishes auth vs infrastructure failures", async () => {
    const subjectToken = "eyJhbGciOiJFZERTQSJ9.eyJzZWNyZXQiOnRydWV9.mcp_tok";
    const clientSecret = "very-secret-client-secret-0123456789!!";

    const scenarios: Array<{
      status: number;
      body: Record<string, string>;
      headers?: Record<string, string>;
      expectedCode: string;
      isAuth: boolean;
      isInfra: boolean;
    }> = [
      {
        status: 400,
        body: {
          error: "invalid_grant",
          error_description: `Bad token ${subjectToken}`,
        },
        expectedCode: "unauthorized",
        isAuth: true,
        isInfra: false,
      },
      {
        status: 400,
        body: {
          error: "invalid_scope",
          error_description: "Requested scope is not authorized",
        },
        expectedCode: "insufficient_scope",
        isAuth: true,
        isInfra: false,
      },
      {
        status: 400,
        body: { error: "invalid_target", error_description: "Invalid target" },
        expectedCode: "bad_request",
        isAuth: false,
        isInfra: false,
      },
      {
        status: 401,
        body: { error: "invalid_client" },
        expectedCode: "unauthorized",
        isAuth: true,
        isInfra: false,
      },
      {
        status: 429,
        body: { error: "temporarily_unavailable" },
        headers: { "retry-after": "15" },
        expectedCode: "rate_limited",
        isAuth: false,
        isInfra: true,
      },
      {
        status: 503,
        body: { error: "server_error" },
        expectedCode: "upstream_unavailable",
        isAuth: false,
        isInfra: true,
      },
    ];

    for (const scenario of scenarios) {
      const mockFetch: typeof fetch = async () =>
        new Response(JSON.stringify(scenario.body), {
          status: scenario.status,
          headers: scenario.headers,
        });

      try {
        await exchangeMcpTokenForApiToken(
          { subjectToken, scopes: ["projects:read"] },
          createTestConfig({
            serviceClient: {
              clientId: "shadowapi-mcp-service",
              clientSecret,
            },
          }),
          { fetchImpl: mockFetch },
        );
        expect.unreachable("Expected exchangeMcpTokenForApiToken to throw");
      } catch (error) {
        expect(error).toBeInstanceOf(ShadowApiError);
        const apiError = error as ShadowApiError;
        expect(apiError.code).toBe(scenario.expectedCode);
        expect(apiError.isAuthorizationFailure).toBe(scenario.isAuth);
        expect(apiError.isInfrastructureFailure).toBe(scenario.isInfra);
        expect(apiError.message).not.toContain(subjectToken);
        expect(apiError.message).not.toContain(clientSecret);
        if (scenario.status === 429) {
          expect(apiError.retryAfterSeconds).toBe(15);
        }
      }
    }
  });

  it("handles network failures and timeouts without leaking tokens or secrets", async () => {
    const subjectToken = "eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiIxMjMifQ.sig123";
    const clientSecret = "super-secret-do-not-leak-0123456789!!";
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const networkFetch: typeof fetch = async () => {
        throw new TypeError(`connect ECONNREFUSED ${clientSecret}`);
      };

      await expect(
        exchangeMcpTokenForApiToken(
          { subjectToken, scopes: ["projects:read"] },
          createTestConfig({
            serviceClient: { clientId: "svc", clientSecret },
          }),
          { fetchImpl: networkFetch },
        ),
      ).rejects.toMatchObject({
        code: "network_error",
        isInfrastructureFailure: true,
        isAuthorizationFailure: false,
      });

      // Real local HTTP server that stalls beyond timeoutMs.
      const slowServer = http.createServer((_req, _res) => {
        // Intentionally never respond.
      });
      servers.push(slowServer);
      await new Promise<void>((resolve) => {
        slowServer.listen(0, "127.0.0.1", resolve);
      });
      const port = (slowServer.address() as AddressInfo).port;

      try {
        await exchangeMcpTokenForApiToken(
          { subjectToken, scopes: ["projects:read"] },
          createTestConfig({
            oauthTokenEndpoint: `http://127.0.0.1:${port}/api/auth/oauth2/token`,
            serviceClient: { clientId: "svc", clientSecret },
          }),
          { timeoutMs: 40 },
        );
        expect.unreachable("Expected timeout error");
      } catch (error) {
        const apiError = error as ShadowApiError;
        expect(apiError.code).toBe("timeout");
        expect(apiError.isInfrastructureFailure).toBe(true);
        expect(apiError.message).not.toContain(subjectToken);
        expect(apiError.message).not.toContain(clientSecret);
      }

      expect(logSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("encodes Unicode client secrets per RFC 6749 §2.3.1", () => {
    const clientId = "shadowapi-mcp-service";
    const unicodeSecret = "pässwörd-🔑";
    const header = encodeBasicAuthCredentials(clientId, unicodeSecret);

    expect(decodeRfc6749BasicHeader(header)).toEqual({
      clientId,
      clientSecret: unicodeSecret,
    });
  });

  it("rejects scope escalation and malformed scope formatting in 200 responses", async () => {
    const badScopePayloads = [
      // Escalated scope (globally approved, but not requested)
      "projects:read projects:write",
      // Leading / trailing whitespace
      " projects:read",
      "projects:read ",
      // Repeated spaces / empty element
      "projects:read  projects:read",
      "",
    ];

    for (const scope of badScopePayloads) {
      const mockFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            access_token: "valid-api-token",
            token_type: "Bearer",
            expires_in: 60,
            scope,
          }),
          { status: 200 },
        );

      await expect(
        exchangeMcpTokenForApiToken(
          { subjectToken: "mcp-token", scopes: ["projects:read"] },
          createTestConfig(),
          { fetchImpl: mockFetch },
        ),
      ).rejects.toMatchObject({
        code: "malformed_response",
        status: 200,
      });
    }
  });

  it("rejects out-of-range/non-integer expires_in and whitespace/control-char access_token", async () => {
    const invalidPayloads = [
      { access_token: "tok", token_type: "Bearer", expires_in: 60.5, scope: "projects:read" },
      { access_token: "tok", token_type: "Bearer", expires_in: 999999, scope: "projects:read" },
      { access_token: "tok", token_type: "Bearer", expires_in: 0, scope: "projects:read" },
      { access_token: "tok", token_type: "Bearer", expires_in: -10, scope: "projects:read" },
      { access_token: "tok", token_type: "Bearer", expires_in: 61, scope: "projects:read" },
      { access_token: "tok with space", token_type: "Bearer", expires_in: 60, scope: "projects:read" },
      { access_token: "   ", token_type: "Bearer", expires_in: 60, scope: "projects:read" },
      { access_token: "tok\nnewline", token_type: "Bearer", expires_in: 60, scope: "projects:read" },
      { access_token: "tok\u0000null", token_type: "Bearer", expires_in: 60, scope: "projects:read" },
    ];

    for (const payload of invalidPayloads) {
      const mockFetch: typeof fetch = async () =>
        new Response(JSON.stringify(payload), { status: 200 });

      await expect(
        exchangeMcpTokenForApiToken(
          { subjectToken: "mcp-token", scopes: ["projects:read"] },
          createTestConfig(),
          { fetchImpl: mockFetch },
        ),
      ).rejects.toMatchObject({
        code: "malformed_response",
        status: 200,
      });
    }
  });

  it("ignores invalid/oversized/control-char X-Request-Id response headers", async () => {
    const invalidIds = [
      "a".repeat(129),
      "bad id with spaces",
      "bad;header",
    ];

    for (const badId of invalidIds) {
      const mockFetch: typeof fetch = async () =>
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "x-request-id": badId },
        });

      await expect(
        exchangeMcpTokenForApiToken(
          {
            subjectToken: "mcp-token",
            scopes: ["projects:read"],
            requestId: "safe-req-1",
          },
          createTestConfig(),
          { fetchImpl: mockFetch },
        ),
      ).rejects.toMatchObject({
        code: "unauthorized",
        requestId: "safe-req-1",
      });
    }
  });
});
