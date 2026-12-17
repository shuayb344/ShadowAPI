import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  buildPaginationQuery,
  ShadowApiClient,
} from "./client.js";
import {
  isAuthorizationFailureError,
  isInfrastructureFailureError,
  parseRetryAfterSeconds,
  ShadowApiError,
} from "./errors.js";

describe("buildPaginationQuery", () => {
  it("defaults limit to 25 and offset to 0", () => {
    expect(buildPaginationQuery()).toEqual({ limit: 25, offset: 0 });
  });

  it("accepts boundary values and rejects out-of-range values", () => {
    expect(buildPaginationQuery({ limit: 1, offset: 0 })).toEqual({
      limit: 1,
      offset: 0,
    });
    expect(buildPaginationQuery({ limit: 100, offset: 1_000_000 })).toEqual({
      limit: 100,
      offset: 1_000_000,
    });

    expect(() => buildPaginationQuery({ limit: 0 })).toThrow(ShadowApiError);
    expect(() => buildPaginationQuery({ limit: 101 })).toThrow(ShadowApiError);
    expect(() => buildPaginationQuery({ offset: -1 })).toThrow(ShadowApiError);
    expect(() => buildPaginationQuery({ offset: 1_000_001 })).toThrow(
      ShadowApiError,
    );
  });
});

describe("parseRetryAfterSeconds", () => {
  it("parses integer seconds and HTTP-date values", () => {
    expect(parseRetryAfterSeconds("42")).toBe(42);
    expect(parseRetryAfterSeconds(" 0 ")).toBe(0);

    const nowMs = Date.parse("2026-12-18T08:00:00.000Z");
    expect(
      parseRetryAfterSeconds("Fri, 18 Dec 2026 08:00:30 GMT", nowMs),
    ).toBe(30);
    expect(
      parseRetryAfterSeconds("Fri, 18 Dec 2026 07:59:00 GMT", nowMs),
    ).toBe(0);

    expect(parseRetryAfterSeconds("")).toBeUndefined();
    expect(parseRetryAfterSeconds("-5")).toBeUndefined();
    expect(parseRetryAfterSeconds("invalid-date")).toBeUndefined();
  });
});

describe("ShadowApiClient", () => {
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

  it("sends Authorization Bearer header, X-Request-Id, query params, and JSON body", async () => {
    let capturedUrl = "";
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({ project: { id: "p1", name: "Demo" } }),
        {
          status: 201,
          headers: {
            "content-type": "application/json",
            "x-request-id": "corr-001",
          },
        },
      );
    };

    const client = new ShadowApiClient(
      { apiBaseUrl: "http://127.0.0.1:3001/" },
      { fetchImpl: mockFetch },
    );

    const schema = z.object({
      project: z.object({ id: z.string(), name: z.string() }),
    });

    const data = await client.post(
      "/api/projects",
      "delegated-api-token",
      { name: "Demo" },
      {
        query: { dryRun: false, omitted: undefined },
        requestId: "corr-001",
        responseSchema: schema,
      },
    );

    expect(capturedUrl).toBe("http://127.0.0.1:3001/api/projects?dryRun=false");
    expect(capturedInit?.method).toBe("POST");
    expect(capturedInit?.redirect).toBe("error");
    expect(capturedInit?.body).toBe(JSON.stringify({ name: "Demo" }));

    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer delegated-api-token");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["X-Request-Id"]).toBe("corr-001");
    expect(data).toEqual({ project: { id: "p1", name: "Demo" } });
  });

  it("rejects empty or whitespace-containing access tokens", async () => {
    const client = new ShadowApiClient({ apiBaseUrl: "http://127.0.0.1:3001" });
    await expect(client.get("/api/projects", "")).rejects.toMatchObject({
      code: "unauthorized",
    });
    await expect(client.get("/api/projects", "bad token")).rejects.toMatchObject({
      code: "unauthorized",
    });
  });

  it("rejects malformed JSON and empty responses when JSON schema is expected", async () => {
    const schema = z.object({ projects: z.array(z.unknown()) });

    const malformedClient = new ShadowApiClient(
      { apiBaseUrl: "http://127.0.0.1:3001" },
      {
        fetchImpl: async () => new Response("<html>oops</html>", { status: 200 }),
      },
    );
    await expect(
      malformedClient.get("/api/projects", "api-token", {
        responseSchema: schema,
      }),
    ).rejects.toMatchObject({ code: "malformed_response", status: 200 });

    const emptyClient = new ShadowApiClient(
      { apiBaseUrl: "http://127.0.0.1:3001" },
      {
        fetchImpl: async () => new Response("", { status: 200 }),
      },
    );
    await expect(
      emptyClient.get("/api/projects", "api-token", {
        responseSchema: schema,
      }),
    ).rejects.toMatchObject({ code: "malformed_response", status: 200 });
  });

  it("normalizes 400, 401, 403, insufficient_scope, 404, 409, 413, 429, and 5xx errors safely", async () => {
    const apiToken = "eyJhbGciOiJFZERTQSJ9.eyJzZWNyZXQiOiJhcGkifQ.sig";

    const cases: Array<{
      status: number;
      body: string;
      headers?: Record<string, string>;
      expectedCode: string;
      isAuth: boolean;
      isInfra: boolean;
      retryAfter?: number;
      requiredScope?: string;
    }> = [
      {
        status: 400,
        body: JSON.stringify({ error: "Bad Request", message: "Invalid UUID" }),
        expectedCode: "bad_request",
        isAuth: false,
        isInfra: false,
      },
      {
        status: 401,
        body: JSON.stringify({
          error: "Unauthorized",
          message: `Token Bearer ${apiToken} expired`,
        }),
        expectedCode: "unauthorized",
        isAuth: true,
        isInfra: false,
      },
      {
        status: 403,
        body: JSON.stringify({
          error: "insufficient_scope",
          message: "Insufficient scope",
        }),
        headers: {
          "www-authenticate":
            'Bearer error="insufficient_scope", scope="projects:write"',
        },
        expectedCode: "insufficient_scope",
        isAuth: true,
        isInfra: false,
        requiredScope: "projects:write",
      },
      {
        status: 403,
        body: JSON.stringify({ error: "Forbidden", message: "Forbidden" }),
        expectedCode: "forbidden",
        isAuth: true,
        isInfra: false,
      },
      {
        status: 404,
        body: JSON.stringify({ error: "Not Found", message: "Project not found" }),
        expectedCode: "not_found",
        isAuth: false,
        isInfra: false,
      },
      {
        status: 409,
        body: JSON.stringify({
          error: "Conflict",
          message: "Limit reached: at most 50 projects",
        }),
        expectedCode: "conflict",
        isAuth: false,
        isInfra: false,
      },
      {
        status: 413,
        body: JSON.stringify({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        }),
        expectedCode: "payload_too_large",
        isAuth: false,
        isInfra: false,
      },
      {
        status: 429,
        body: JSON.stringify({ error: "Too Many Requests" }),
        headers: { "retry-after": "27" },
        expectedCode: "rate_limited",
        isAuth: false,
        isInfra: true,
        retryAfter: 27,
      },
      {
        status: 503,
        body: "Database stack trace password=secret",
        expectedCode: "upstream_unavailable",
        isAuth: false,
        isInfra: true,
      },
    ];

    for (const c of cases) {
      const client = new ShadowApiClient(
        { apiBaseUrl: "http://127.0.0.1:3001" },
        {
          fetchImpl: async () =>
            new Response(c.body, { status: c.status, headers: c.headers }),
        },
      );

      try {
        await client.get("/api/projects", apiToken, { requestId: "req-xyz" });
        expect.unreachable(`Expected status ${c.status} to throw`);
      } catch (error) {
        expect(error).toBeInstanceOf(ShadowApiError);
        const err = error as ShadowApiError;
        expect(err.code).toBe(c.expectedCode);
        expect(err.status).toBe(c.status);
        expect(err.requestId).toBe("req-xyz");
        expect(isAuthorizationFailureError(err)).toBe(c.isAuth);
        expect(isInfrastructureFailureError(err)).toBe(c.isInfra);
        expect(err.message).not.toContain(apiToken);
        expect(err.message).not.toContain("password=secret");
        if (c.retryAfter !== undefined) {
          expect(err.retryAfterSeconds).toBe(c.retryAfter);
        }
        if (c.requiredScope !== undefined) {
          expect(err.requiredScope).toBe(c.requiredScope);
        }
      }
    }
  });

  it("rejects HTTP redirects, network failures, and timeouts", async () => {
    // 1. Real HTTP redirect response rejected by redirect: "error".
    const redirectServer = http.createServer((_req, res) => {
      res.writeHead(302, { location: "http://127.0.0.1:9999/evil" });
      res.end();
    });
    servers.push(redirectServer);
    await new Promise<void>((resolve) => {
      redirectServer.listen(0, "127.0.0.1", resolve);
    });
    const redirectPort = (redirectServer.address() as AddressInfo).port;

    const redirectClient = new ShadowApiClient({
      apiBaseUrl: `http://127.0.0.1:${redirectPort}`,
    });
    await expect(
      redirectClient.get("/api/projects", "api-token"),
    ).rejects.toMatchObject({
      code: "network_error",
      isInfrastructureFailure: true,
    });

    // 2. Real slow HTTP server triggering AbortSignal.timeout.
    const slowServer = http.createServer((_req, _res) => {});
    servers.push(slowServer);
    await new Promise<void>((resolve) => {
      slowServer.listen(0, "127.0.0.1", resolve);
    });
    const slowPort = (slowServer.address() as AddressInfo).port;

    const slowClient = new ShadowApiClient(
      { apiBaseUrl: `http://127.0.0.1:${slowPort}` },
      { timeoutMs: 40 },
    );
    await expect(
      slowClient.get("/api/projects", "api-token"),
    ).rejects.toMatchObject({
      code: "timeout",
      isInfrastructureFailure: true,
    });
  });

  it("rejects protocol-relative paths and unexpected origin changes", async () => {
    const client = new ShadowApiClient({ apiBaseUrl: "http://127.0.0.1:3001" });

    await expect(
      client.get("//evil.example.com/api/projects", "api-token"),
    ).rejects.toMatchObject({
      code: "bad_request",
    });

    await expect(
      client.get("https://evil.example.com/api/projects", "api-token"),
    ).rejects.toMatchObject({
      code: "bad_request",
    });

    const invalidBaseClient = new ShadowApiClient({ apiBaseUrl: "" });
    await expect(
      invalidBaseClient.get("/api/projects", "api-token"),
    ).rejects.toMatchObject({
      code: "configuration_error",
    });
  });

  it("ignores invalid/oversized X-Request-Id response headers and falls back to outgoing ID", async () => {
    const invalidIds = ["x".repeat(129), "invalid id with spaces", "bad/slash"];

    for (const badId of invalidIds) {
      const client = new ShadowApiClient(
        { apiBaseUrl: "http://127.0.0.1:3001" },
        {
          fetchImpl: async () =>
            new Response(JSON.stringify({ error: "Not Found" }), {
              status: 404,
              headers: { "x-request-id": badId },
            }),
        },
      );

      await expect(
        client.get("/api/projects/123", "api-token", {
          requestId: "valid-out-req-9",
        }),
      ).rejects.toMatchObject({
        code: "not_found",
        requestId: "valid-out-req-9",
      });
    }
  });
});
