import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../index";
import { ApiError } from "../client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("API resource modules", () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("projects operations unwrap responses and return project usage directly", async () => {
    const project = {
      id: "proj-1",
      name: "Demo",
      ownerId: "user-1",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const usage = {
      projectId: "proj-1",
      periodStart: "2026-12-01T00:00:00.000Z",
      periodEnd: "2027-01-01T00:00:00.000Z",
      requestCount: 12,
      quotaLimit: 1000,
      remainingRequests: 988,
      percentUsed: 1.2,
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ projects: [project] }));
    await expect(api.projects.list()).resolves.toEqual([project]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/projects?limit=100&offset=0");

    fetchMock.mockResolvedValueOnce(jsonResponse({ project }));
    await expect(api.projects.get("proj-1")).resolves.toEqual(project);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/projects/proj-1");

    fetchMock.mockResolvedValueOnce(jsonResponse({ project }, 201));
    await expect(api.projects.create({ name: "Demo" })).resolves.toEqual(project);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ name: "Demo" }),
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({ project }));
    await expect(api.projects.update("proj-1", { name: "Renamed" })).resolves.toEqual(project);
    expect(fetchMock.mock.calls[3]?.[0]).toBe("/api/projects/proj-1");
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ method: "PATCH" });

    fetchMock.mockResolvedValueOnce(jsonResponse(usage));
    await expect(api.projects.usage("proj-1")).resolves.toEqual(usage);
    expect(fetchMock.mock.calls[4]?.[0]).toBe("/api/projects/proj-1/usage");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.projects.delete("proj-1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[5]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("endpoints and routes operations construct nested paths and unwrap envelopes", async () => {
    const endpoint = {
      id: "ep-1",
      projectId: "proj-1",
      name: "Users",
      publicId: "pub_123",
      isEnabled: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const route = {
      id: "rt-1",
      endpointId: "ep-1",
      method: "GET" as const,
      path: "/users",
      isEnabled: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ endpoints: [endpoint] }));
    await expect(api.endpoints.list("proj-1")).resolves.toEqual([endpoint]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/projects/proj-1/endpoints?limit=100&offset=0",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ endpoint }));
    await expect(api.endpoints.get("proj-1", "ep-1")).resolves.toEqual(endpoint);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/projects/proj-1/endpoints/ep-1");

    fetchMock.mockResolvedValueOnce(jsonResponse({ endpoint }, 201));
    await expect(
      api.endpoints.create("proj-1", { name: "Users" }),
    ).resolves.toEqual(endpoint);
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: "POST" });

    fetchMock.mockResolvedValueOnce(jsonResponse({ endpoint }));
    await expect(
      api.endpoints.update("proj-1", "ep-1", { isEnabled: false }),
    ).resolves.toEqual(endpoint);
    expect(fetchMock.mock.calls[3]?.[0]).toBe("/api/projects/proj-1/endpoints/ep-1");

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.endpoints.delete("proj-1", "ep-1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[4]?.[1]).toMatchObject({ method: "DELETE" });

    fetchMock.mockResolvedValueOnce(jsonResponse({ routes: [route] }));
    await expect(api.routes.list("proj-1", "ep-1")).resolves.toEqual([route]);
    expect(fetchMock.mock.calls[5]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes?limit=100&offset=0",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ route }));
    await expect(api.routes.get("proj-1", "ep-1", "rt-1")).resolves.toEqual(route);
    expect(fetchMock.mock.calls[6]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ route }, 201));
    await expect(
      api.routes.create("proj-1", "ep-1", { method: "GET", path: "/users" }),
    ).resolves.toEqual(route);

    fetchMock.mockResolvedValueOnce(jsonResponse({ route }));
    await expect(
      api.routes.update("proj-1", "ep-1", "rt-1", { isEnabled: false }),
    ).resolves.toEqual(route);
    expect(fetchMock.mock.calls[8]?.[1]).toMatchObject({ method: "PATCH" });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.routes.delete("proj-1", "ep-1", "rt-1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[9]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1",
    );
    expect(fetchMock.mock.calls[9]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("scenarios operations handle deeply nested paths and updates", async () => {
    const scenario = {
      id: "sc-1",
      routeId: "rt-1",
      name: "Rate limited",
      isDefault: false,
      priority: 10,
      statusCode: 429,
      responseBody: '{"error":"too_many_requests"}',
      responseHeaders: { "retry-after": "60" },
      delayMs: 0,
      failureType: "http_error" as const,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
      conditions: [
        {
          id: "cond-1",
          scenarioId: "sc-1",
          source: "header" as const,
          property: "x-mode",
          operator: "equals" as const,
          value: "limit",
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ scenarios: [scenario] }));
    await expect(api.scenarios.list("proj-1", "ep-1", "rt-1")).resolves.toEqual([
      scenario,
    ]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1/scenarios",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ scenario }));
    await expect(
      api.scenarios.get("proj-1", "ep-1", "rt-1", "sc-1"),
    ).resolves.toEqual(scenario);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1/scenarios/sc-1",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ scenario }, 201));
    const created = await api.scenarios.create("proj-1", "ep-1", "rt-1", {
      name: "Rate limited",
      priority: 10,
      statusCode: 429,
      conditions: [
        { source: "header", property: "x-mode", operator: "equals", value: "limit" },
      ],
    });
    expect(created).toEqual(scenario);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1/scenarios",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ scenario }));
    await expect(
      api.scenarios.update("proj-1", "ep-1", "rt-1", "sc-1", { delayMs: 250 }),
    ).resolves.toEqual(scenario);
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ method: "PATCH" });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      api.scenarios.delete("proj-1", "ep-1", "rt-1", "sc-1"),
    ).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[4]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/routes/rt-1/scenarios/sc-1",
    );
  });

  it("apiKeys.create preserves the one-time raw key and revoke hits POST /revoke", async () => {
    const apiKeySummary = {
      id: "key-1",
      endpointId: "ep-1",
      name: "CI Key",
      keyPrefix: "sk_test_",
      expiresAt: null,
      revokedAt: null,
      createdAt: "2026-12-01T00:00:00.000Z",
    };
    const createdKey = {
      ...apiKeySummary,
      key: "sk_test_secret_123",
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ apiKeys: [apiKeySummary] }));
    await expect(api.apiKeys.list("proj-1", "ep-1")).resolves.toEqual([
      apiKeySummary,
    ]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/api-keys?limit=100&offset=0",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ apiKey: createdKey }, 201));
    const result = await api.apiKeys.create("proj-1", "ep-1", { name: "CI Key" });
    expect(result).toEqual(createdKey);
    expect(result.key).toBe("sk_test_secret_123");

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        apiKey: {
          ...apiKeySummary,
          revokedAt: "2026-12-02T00:00:00.000Z",
        },
      }),
    );
    const revoked = await api.apiKeys.revoke("proj-1", "ep-1", "key-1");
    expect(revoked.revokedAt).toBe("2026-12-02T00:00:00.000Z");
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/api-keys/key-1/revoke",
    );
    expect(fetchMock.mock.calls[2]?.[1]).toMatchObject({ method: "POST" });

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      api.apiKeys.delete("proj-1", "ep-1", "key-1"),
    ).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[3]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/api-keys/key-1",
    );
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ method: "DELETE" });
  });

  it("cors operations list, create, and delete rules", async () => {
    const rule = {
      id: "cors-1",
      endpointId: "ep-1",
      origin: "https://app.example.com",
      allowCredentials: true,
      createdAt: "2026-12-01T00:00:00.000Z",
    };

    fetchMock.mockResolvedValueOnce(jsonResponse({ cors: [rule] }));
    await expect(api.cors.list("proj-1", "ep-1")).resolves.toEqual([rule]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/cors?limit=100&offset=0",
    );

    fetchMock.mockResolvedValueOnce(jsonResponse({ cors: rule }, 201));
    await expect(
      api.cors.create("proj-1", "ep-1", {
        origin: "https://app.example.com",
        allowCredentials: true,
      }),
    ).resolves.toEqual(rule);

    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.cors.delete("proj-1", "ep-1", "cors-1")).resolves.toBeUndefined();
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/cors/cors-1",
    );
  });
  it("list operations follow pagination until the last page", async () => {
    const pageOne = {
      id: "proj-1",
      name: "One",
      ownerId: "user-1",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    const pageTwo = { ...pageOne, id: "proj-2", name: "Two" };

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          projects: [pageOne],
          pagination: { limit: 100, offset: 0, total: 2, hasMore: true },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          projects: [pageTwo],
          pagination: { limit: 100, offset: 100, total: 2, hasMore: false },
        }),
      );

    await expect(api.projects.list()).resolves.toEqual([pageOne, pageTwo]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/projects?limit=100&offset=0");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "/api/projects?limit=100&offset=100",
    );
  });

  it("history.list passes filter and pagination query params and preserves envelope", async () => {
    const payload = {
      history: [
        {
          id: "hist-1",
          projectId: "proj-1",
          endpointId: "ep-1",
          routeId: "rt-1",
          scenarioId: null,
          scenarioName: null,
          httpMethod: "POST",
          path: "/orders",
          statusCode: 200,
          durationMs: 14,
          delayMs: 0,
          matched: true,
          failureType: null,
          createdAt: "2026-12-01T00:00:00.000Z",
        },
      ],
      pagination: {
        limit: 20,
        offset: 40,
        total: 100,
        hasMore: true,
      },
    };

    fetchMock.mockResolvedValueOnce(jsonResponse(payload));
    const result = await api.history.list("proj-1", "ep-1", {
      limit: 20,
      offset: 40,
      routeId: "rt-1",
      httpMethod: "POST",
      statusCode: 200,
      failureType: undefined,
    });

    expect(result).toEqual(payload);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/projects/proj-1/endpoints/ep-1/history?limit=20&offset=40&routeId=rt-1&statusCode=200&httpMethod=POST",
    );
  });

  it("account.delete sends DELETE /api/account with no body and accepts 204", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api.account.delete()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/account");
    expect(init.method).toBe("DELETE");
    expect(init.credentials).toBe("same-origin");
    expect(init.body).toBeUndefined();
  });

  it("account.delete propagates HTTP errors as ApiError", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { error: "Unauthorized", message: "Authentication required" },
        401,
      ),
    );
    await expect(api.account.delete()).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      message: "Authentication required",
    });
    expect(ApiError).toBeDefined();
  });
});
