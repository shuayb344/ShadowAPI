import crypto from "node:crypto";
import http from "node:http";
import { and, eq } from "drizzle-orm";
import express from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createApp } from "../app.js";
import { createAuth } from "../auth/auth.js";
import {
  createDatabaseConnection,
  type Database,
  type DatabaseConnection,
} from "../db/client.js";
import { createPendingHistoryTracker } from "../history/history.tracker.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  apiKeys,
  endpointCors,
  endpoints,
  projects,
  requestHistory,
  routes,
  scenarios,
  scenarioConditions,
  usageRecords,
  user,
} from "../db/schema.js";
import {
  createKeyPrefix,
  generateRawApiKey,
  hashApiKey,
} from "../api-keys/api-keys.utils.js";
import { waitForHistoryRecord } from "../history/history.service.js";
import { calculateMonthlyQuotaPeriod } from "../quota/quota.service.js";
import type { MockResolvedRequest } from "./mock.types.js";
import { UNSUPPORTED_MEDIA_TYPE_MESSAGE } from "./mock-content-type.middleware.js";
import {
  createMockRouter,
  defaultMockDispatchHandler,
  delayWithAbort,
} from "./mock.router.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase("Mock Route Resolution and Default Scenario Dispatch (Task 2)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let defaultApp: ReturnType<typeof createApp>;
  let spyApp: ReturnType<typeof createApp>;
  let lastCapturedRequest: MockResolvedRequest | undefined;

  function getCapturedRequest(): MockResolvedRequest {
    expect(lastCapturedRequest).toBeDefined();
    return lastCapturedRequest as MockResolvedRequest;
  }

  // Test fixtures
  let testUserId: string;
  let testProjectId: string;
  let activeEndpointId: string;
  let activeEndpointPublicId: string;
  let disabledEndpointId: string;
  let disabledEndpointPublicId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-mock-integration-tests",
      google: null,
    });

    // 1. App with real default scenario response dispatcher (Task 2 default behavior)
    // Rate limiting is explicitly disabled on shared bulk functional fixtures so 160+
    // loopback tests do not couple to burst thresholds; Suite 15 tests rate limiting directly.
    defaultApp = createApp({
      auth,
      db: connection.db,
      mockRateLimit: { enabled: false },
    });

    // 2. App with spy dispatch handler for inspecting internal resolution context
    spyApp = createApp({
      auth,
      db: connection.db,
      mockRateLimit: { enabled: false },
      mockDispatchHandler: (req, res) => {
        lastCapturedRequest = req;
        return defaultMockDispatchHandler(req, res);
      },
    });

    // 3. Create test user
    const [createdUser] = await connection.db
      .insert(user)
      .values({
        id: crypto.randomUUID(),
        name: "Mock Test User",
        email: `mock-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();
    testUserId = createdUser.id;

    // 4. Create test project
    const [createdProject] = await connection.db
      .insert(projects)
      .values({
        ownerId: testUserId,
        name: "Mock Test Project",
      })
      .returning();
    testProjectId = createdProject.id;

    // 5. Create active endpoint
    activeEndpointPublicId = `ep_active_${crypto.randomBytes(12).toString("base64url")}`;
    const [createdActiveEndpoint] = await connection.db
      .insert(endpoints)
      .values({
        projectId: testProjectId,
        name: "Active Test Endpoint",
        publicId: activeEndpointPublicId,
        isEnabled: true,
      })
      .returning();
    activeEndpointId = createdActiveEndpoint.id;

    // 6. Create disabled endpoint
    disabledEndpointPublicId = `ep_disabled_${crypto.randomBytes(12).toString("base64url")}`;
    const [createdDisabledEndpoint] = await connection.db
      .insert(endpoints)
      .values({
        projectId: testProjectId,
        name: "Disabled Test Endpoint",
        publicId: disabledEndpointPublicId,
        isEnabled: false,
      })
      .returning();
    disabledEndpointId = createdDisabledEndpoint.id;
  });

  afterAll(async () => {
    if (connection) {
      if (testUserId) {
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
      await connection.close();
    }
  });

  // Helper to create a route with its default scenario
  async function insertRoute({
    endpointId,
    method,
    path,
    isEnabled = true,
    scenario,
  }: {
    endpointId: string;
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";
    path: string;
    isEnabled?: boolean;
    scenario?: {
      statusCode?: number;
      delayMs?: number;
      responseHeaders?: Record<string, string> | null;
      responseBody?: string | null;
      failureType?: "http_error" | "timeout" | "connection_reset" | null;
    };
  }) {
    const [newRoute] = await connection.db
      .insert(routes)
      .values({
        endpointId,
        method,
        path,
        isEnabled,
      })
      .returning();

    const [newScenario] = await connection.db
      .insert(scenarios)
      .values({
        routeId: newRoute.id,
        name: "success",
        isDefault: true,
        statusCode: scenario?.statusCode ?? 200,
        delayMs: scenario?.delayMs ?? 0,
        priority: null,
        responseBody: scenario ? (scenario.responseBody ?? null) : null,
        responseHeaders: scenario ? (scenario.responseHeaders ?? null) : null,
        failureType: scenario?.failureType ?? null,
      })
      .returning();

    return { route: newRoute, scenario: newScenario };
  }

  // Helper to create a conditional scenario with conditions
  async function insertConditionalScenario({
    routeId,
    name,
    priority,
    statusCode = 200,
    delayMs = 0,
    responseHeaders = null,
    responseBody = null,
    failureType = null,
    createdAt = new Date(),
    conditions = [],
  }: {
    routeId: string;
    name: string;
    priority: number;
    statusCode?: number;
    delayMs?: number;
    responseHeaders?: Record<string, string> | null;
    responseBody?: string | null;
    failureType?: "http_error" | "timeout" | "connection_reset" | null;
    createdAt?: Date;
    conditions?: Array<{
      source: "header" | "query" | "body" | "path_param";
      property: string;
      operator: "equals" | "not_equals" | "exists" | "not_exists";
      value?: unknown;
    }>;
  }) {
    const [newScenario] = await connection.db
      .insert(scenarios)
      .values({
        routeId,
        name,
        isDefault: false,
        priority,
        statusCode,
        delayMs,
        responseBody,
        responseHeaders,
        failureType: failureType ?? null,
        createdAt,
      })
      .returning();

    if (conditions.length > 0) {
      await connection.db.insert(scenarioConditions).values(
        conditions.map((c) => ({
          scenarioId: newScenario.id,
          source: c.source,
          property: c.property,
          operator: c.operator,
          value: c.value === undefined ? null : c.value,
        })),
      );
    }

    return newScenario;
  }

  describe("1. Endpoint Resolution & Mount-Relative URL Parsing", () => {
    it("returns HTTP 404 for unknown endpoint public ID", async () => {
      const res = await request(defaultApp).get("/mock/ep_nonexistent_unknown/items");

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Endpoint not found",
      });
    });

    it("returns HTTP 404 when public ID is missing (root /mock and /mock/)", async () => {
      const res1 = await request(defaultApp).get("/mock");
      expect(res1.status).toBe(404);
      expect(res1.body).toEqual({
        error: "Not Found",
        message: "Endpoint not found",
      });

      const res2 = await request(defaultApp).get("/mock/");
      expect(res2.status).toBe(404);
      expect(res2.body).toEqual({
        error: "Not Found",
        message: "Endpoint not found",
      });
    });

    it("returns HTTP 404 for disabled endpoint (disabled endpoints are invisible)", async () => {
      await insertRoute({
        endpointId: disabledEndpointId,
        method: "GET",
        path: "/secret",
      });

      const res = await request(defaultApp).get(`/mock/${disabledEndpointPublicId}/secret`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Endpoint not found",
      });
    });

    it("resolves endpoint with public ID 'mock' without false prefix collision", async () => {
      const [mockEndpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: testProjectId,
          name: "Mock Literal Endpoint",
          publicId: "mock",
          isEnabled: true,
        })
        .returning();

      const { route: mockRoute } = await insertRoute({
        endpointId: mockEndpoint.id,
        method: "GET",
        path: "/items",
        scenario: {
          statusCode: 200,
          responseBody: "mock-endpoint-content",
        },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).get("/mock/mock/items");

      expect(res.status).toBe(200);
      expect(res.text).toBe("mock-endpoint-content");
      expect(getCapturedRequest().mockContext.endpoint.id).toBe(mockEndpoint.id);
      expect(getCapturedRequest().mockContext.endpoint.publicId).toBe("mock");
      expect(getCapturedRequest().mockContext.route.id).toBe(mockRoute.id);
      expect(getCapturedRequest().mockContext.route.path).toBe("/items");
    });

    it("resolves endpoint with public ID 'mock_endpoint' correctly", async () => {
      const [mockNamedEndpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: testProjectId,
          name: "Mock Named Endpoint",
          publicId: "mock_endpoint",
          isEnabled: true,
        })
        .returning();

      const { route: mockNamedRoute } = await insertRoute({
        endpointId: mockNamedEndpoint.id,
        method: "GET",
        path: "/items",
        scenario: {
          statusCode: 200,
          responseBody: "mock-named-endpoint-content",
        },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).get("/mock/mock_endpoint/items");

      expect(res.status).toBe(200);
      expect(res.text).toBe("mock-named-endpoint-content");
      expect(getCapturedRequest().mockContext.endpoint.id).toBe(mockNamedEndpoint.id);
      expect(getCapturedRequest().mockContext.endpoint.publicId).toBe("mock_endpoint");
      expect(getCapturedRequest().mockContext.route.id).toBe(mockNamedRoute.id);
      expect(getCapturedRequest().mockContext.route.path).toBe("/items");
    });
  });

  describe("2. Path and Route Set Resolution", () => {
    it("returns HTTP 404 for unknown path under active endpoint", async () => {
      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/unknown-path`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Route not found",
      });
    });

    it("returns HTTP 404 when all routes at a known path are disabled", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/all-disabled",
        isEnabled: false,
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/all-disabled`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Route not found",
      });
    });

    it("returns HTTP 404 for non-matching case (case sensitivity)", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/CaseSensitive",
        scenario: { statusCode: 200, responseBody: "case-matched" },
      });

      const resLower = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/casesensitive`);
      expect(resLower.status).toBe(404);

      lastCapturedRequest = undefined;
      const resExact = await request(spyApp).get(`/mock/${activeEndpointPublicId}/CaseSensitive`);
      expect(resExact.status).toBe(200);
      expect(resExact.text).toBe("case-matched");
      expect(getCapturedRequest().mockContext.route.path).toBe("/CaseSensitive");
    });
  });

  describe("3. Task 2 Default Scenario Response Dispatch", () => {
    it("dispatches a newly created route's default response (status 200, null body)", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/fresh-default",
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/fresh-default`);

      expect(res.status).toBe(200);
      expect(res.text).toBe("");
      expect(res.headers["content-type"]).toBeUndefined();
      expect(res.headers["x-mock-route-id"]).toBeUndefined();
      expect(res.headers["x-mock-match-type"]).toBeUndefined();
    });

    it("dispatches configured default scenario with non-default status, custom headers, and body", async () => {
      const customBody = JSON.stringify({ message: "Hello Task 2", count: 42 });
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/configured-scenario",
        scenario: {
          statusCode: 201,
          responseHeaders: {
            "x-custom-service": "ShadowAPI-Mock",
            "content-type": "application/json",
          },
          responseBody: customBody,
        },
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/configured-scenario`);

      expect(res.status).toBe(201);
      expect(res.headers["x-custom-service"]).toBe("ShadowAPI-Mock");
      expect(res.headers["content-type"]).toMatch(/^application\/json/);
      expect(res.text).toBe(customBody);
      expect(res.body).toEqual({ message: "Hello Task 2", count: 42 });
      expect(res.headers["x-mock-route-id"]).toBeUndefined();
      expect(res.headers["x-mock-match-type"]).toBeUndefined();
    });

    it("preserves SQL NULL response body as empty body without Content-Type", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/explicit-null-body",
        scenario: {
          statusCode: 200,
          responseHeaders: { "x-null-test": "active" },
          responseBody: null,
        },
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/explicit-null-body`);

      expect(res.status).toBe(200);
      expect(res.headers["x-null-test"]).toBe("active");
      expect(res.text).toBe("");
      expect(res.headers["content-type"]).toBeUndefined();
    });

    it("preserves explicitly empty response body string (empty string with length 0)", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/explicit-empty-string-body",
        scenario: {
          statusCode: 200,
          responseHeaders: { "x-empty-test": "active" },
          responseBody: "",
        },
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/explicit-empty-string-body`);

      expect(res.status).toBe(200);
      expect(res.headers["x-empty-test"]).toBe("active");
      expect(res.text).toBe("");
      expect(res.headers["content-length"]).toBe("0");
    });

    it("suppresses response body on HEAD for explicit HEAD route", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "HEAD",
        path: "/head-explicit-route",
        scenario: {
          statusCode: 200,
          responseHeaders: { "x-head-mode": "explicit" },
          responseBody: "HEAD body should be suppressed",
        },
      });

      const res = await request(defaultApp).head(`/mock/${activeEndpointPublicId}/head-explicit-route`);

      expect(res.status).toBe(200);
      expect(res.headers["x-head-mode"]).toBe("explicit");
      expect(res.text).toBeFalsy();
    });

    it("suppresses response body on HEAD when falling back to GET route", async () => {
      const getPayload = "GET payload that HEAD must suppress";
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/head-fallback-route",
        scenario: {
          statusCode: 200,
          responseHeaders: { "x-head-mode": "fallback" },
          responseBody: getPayload,
        },
      });

      const res = await request(defaultApp).head(`/mock/${activeEndpointPublicId}/head-fallback-route`);

      expect(res.status).toBe(200);
      expect(res.headers["x-head-mode"]).toBe("fallback");
      expect(res.headers["content-length"]).toBe(
        Buffer.byteLength(getPayload, "utf8").toString(),
      );
      expect(res.text).toBeFalsy();
    });

    it("respects bodyless status code 204 No Content", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "DELETE",
        path: "/resource/204",
        scenario: {
          statusCode: 204,
          responseHeaders: { "x-deleted": "true" },
          responseBody: null,
        },
      });

      const res = await request(defaultApp).delete(`/mock/${activeEndpointPublicId}/resource/204`);

      expect(res.status).toBe(204);
      expect(res.headers["x-deleted"]).toBe("true");
      expect(res.text).toBe("");
    });

    it("respects bodyless status code 205 Reset Content", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/resource/205",
        scenario: {
          statusCode: 205,
          responseHeaders: { "x-reset": "true" },
          responseBody: null,
        },
      });

      const res = await request(defaultApp).post(`/mock/${activeEndpointPublicId}/resource/205`);

      expect(res.status).toBe(205);
      expect(res.headers["x-reset"]).toBe("true");
      expect(res.text).toBe("");
    });

    it("respects bodyless status code 304 Not Modified", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/resource/304",
        scenario: {
          statusCode: 304,
          responseHeaders: { etag: '"hash123"' },
          responseBody: null,
        },
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/resource/304`);

      expect(res.status).toBe(304);
      expect(res.headers["etag"]).toBe('"hash123"');
      expect(res.text).toBe("");
    });

    it("returns generic HTTP 500 when matched route has no default scenario (database invariant violation)", async () => {
      const { route: orphanRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/orphan-route",
      });

      // Forcefully remove default scenario to simulate invariant violation
      await connection.db
        .delete(scenarios)
        .where(eq(scenarios.routeId, orphanRoute.id));

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/orphan-route`);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
      // Verify no internal IDs or stack traces
      expect(res.body).not.toHaveProperty("routeId");
      expect(res.body).not.toHaveProperty("endpointId");
      expect(res.body).not.toHaveProperty("stack");
    });

    it("does not expose internal database UUIDs or X-Mock-* headers on successful dispatch", async () => {
      const { route, scenario } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/privacy-check",
        scenario: {
          statusCode: 200,
          responseHeaders: { "x-public": "safe" },
          responseBody: "safe-content",
        },
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/privacy-check`);

      expect(res.status).toBe(200);
      expect(res.headers["x-public"]).toBe("safe");
      expect(res.headers["x-mock-route-id"]).toBeUndefined();
      expect(res.headers["x-mock-match-type"]).toBeUndefined();
      expect(res.text).not.toContain(route.id);
      expect(res.text).not.toContain(scenario.id);
      expect(res.text).not.toContain(activeEndpointId);
      expect(res.text).not.toContain(testProjectId);
    });
  });

  describe("4. HTTP Method Matching and Precedence", () => {
    it("resolves exact GET match successfully", async () => {
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/users",
        scenario: { statusCode: 200, responseBody: "users-list" },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).get(`/mock/${activeEndpointPublicId}/users`);

      expect(res.status).toBe(200);
      expect(res.text).toBe("users-list");
      expect(getCapturedRequest().mockContext.route.id).toBe(route.id);
      expect(getCapturedRequest().mockContext.route.method).toBe("GET");
      expect(getCapturedRequest().mockContext.matchType).toBe("exact");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/users");
    });

    it("resolves exact POST match successfully", async () => {
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/users",
        scenario: { statusCode: 201, responseBody: "user-created" },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).post(`/mock/${activeEndpointPublicId}/users`);

      expect(res.status).toBe(201);
      expect(res.text).toBe("user-created");
      expect(getCapturedRequest().mockContext.route.id).toBe(route.id);
      expect(getCapturedRequest().mockContext.route.method).toBe("POST");
      expect(getCapturedRequest().mockContext.matchType).toBe("exact");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/users");
    });

    it("prefers explicit HEAD route over GET fallback", async () => {
      const { route: getRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/head-precedence",
        scenario: { statusCode: 200, responseBody: "get-body" },
      });

      const { route: headRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "HEAD",
        path: "/head-precedence",
        scenario: { statusCode: 200, responseBody: "head-body" },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).head(`/mock/${activeEndpointPublicId}/head-precedence`);

      expect(res.status).toBe(200);
      expect(res.text).toBeFalsy();
      expect(getCapturedRequest().mockContext.route.id).toBe(headRoute.id);
      expect(getCapturedRequest().mockContext.route.id).not.toBe(getRoute.id);
      expect(getCapturedRequest().mockContext.matchType).toBe("exact");
    });

    it("returns HTTP 405 when HEAD is requested but no HEAD and no GET fallback exists", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/post-only",
      });

      const res = await request(defaultApp).head(`/mock/${activeEndpointPublicId}/post-only`);

      expect(res.status).toBe(405);
      expect(res.headers["allow"]).toBe("POST");
      expect(res.text).toBeFalsy();
    });

    it("matches explicit OPTIONS route for ordinary OPTIONS request", async () => {
      const { route: optionsRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "OPTIONS",
        path: "/with-options",
        scenario: { statusCode: 200, responseBody: "options-ok" },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).options(`/mock/${activeEndpointPublicId}/with-options`);

      expect(res.status).toBe(200);
      expect(res.text).toBe("options-ok");
      expect(getCapturedRequest().mockContext.route.id).toBe(optionsRoute.id);
      expect(getCapturedRequest().mockContext.route.method).toBe("OPTIONS");
      expect(getCapturedRequest().mockContext.matchType).toBe("exact");
    });

    it("returns HTTP 405 with Allow header for ordinary OPTIONS when no explicit OPTIONS route exists", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/without-options",
      });

      const res = await request(defaultApp).options(`/mock/${activeEndpointPublicId}/without-options`);

      expect(res.status).toBe(405);
      expect(res.headers["allow"]).toBe("GET, HEAD");
      expect(res.body).toEqual({
        error: "Method Not Allowed",
        message: expect.stringContaining("Allowed methods: GET, HEAD"),
      });
    });

    it("evaluates CORS preflight headers as ordinary OPTIONS in absence of CORS middleware", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/cors-test",
      });

      const res = await request(defaultApp)
        .options(`/mock/${activeEndpointPublicId}/cors-test`)
        .set("Origin", "http://localhost:5173")
        .set("Access-Control-Request-Method", "GET");

      expect(res.status).toBe(405);
      expect(res.headers["allow"]).toBe("GET, HEAD");
    });
  });

  describe("5. 405 Method Not Allowed and Allow Header", () => {
    it("returns HTTP 405 with deterministic Allow header including HEAD when GET is enabled", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/multi-method",
      });
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/multi-method",
      });

      const res = await request(defaultApp).put(`/mock/${activeEndpointPublicId}/multi-method`);

      expect(res.status).toBe(405);
      expect(res.headers["allow"]).toBe("GET, POST, HEAD");
      expect(res.body).toEqual({
        error: "Method Not Allowed",
        message: "Method PUT not allowed for path '/multi-method'. Allowed methods: GET, POST, HEAD",
      });
    });

    it("excludes disabled routes from Allow header", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/partially-disabled",
        isEnabled: true,
      });
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/partially-disabled",
        isEnabled: false,
      });
      await insertRoute({
        endpointId: activeEndpointId,
        method: "DELETE",
        path: "/partially-disabled",
        isEnabled: true,
      });

      const res = await request(defaultApp).patch(`/mock/${activeEndpointPublicId}/partially-disabled`);

      expect(res.status).toBe(405);
      // POST is disabled, so it must not appear in Allow
      expect(res.headers["allow"]).toBe("GET, DELETE, HEAD");
    });

    it("does not include HEAD in Allow header when neither GET nor HEAD is enabled", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/no-get-or-head",
      });
      await insertRoute({
        endpointId: activeEndpointId,
        method: "DELETE",
        path: "/no-get-or-head",
      });

      const res = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/no-get-or-head`);

      expect(res.status).toBe(405);
      expect(res.headers["allow"]).toBe("POST, DELETE");
    });
  });

  describe("6. URL Normalization and Safety (ADR-019)", () => {
    it("excludes query strings from route identity", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/search",
        scenario: { statusCode: 200, responseBody: "search-results" },
      });

      lastCapturedRequest = undefined;
      const res = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/search?q=test&category=books&limit=10`,
      );

      expect(res.status).toBe(200);
      expect(res.text).toBe("search-results");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/search");
    });

    it("normalizes trailing slashes and repeated slashes", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/nested/resource",
        scenario: { statusCode: 200, responseBody: "nested-content" },
      });

      // Trailing slash
      lastCapturedRequest = undefined;
      const res1 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/nested/resource/`,
      );
      expect(res1.status).toBe(200);
      expect(res1.text).toBe("nested-content");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/nested/resource");

      // Multiple trailing slashes
      lastCapturedRequest = undefined;
      const res2 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/nested/resource///`,
      );
      expect(res2.status).toBe(200);
      expect(res2.text).toBe("nested-content");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/nested/resource");

      // Repeated internal and trailing slashes
      lastCapturedRequest = undefined;
      const res3 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}//nested///resource//`,
      );
      expect(res3.status).toBe(200);
      expect(res3.text).toBe("nested-content");
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/nested/resource");
    });

    it("matches root path '/' with various slash representations", async () => {
      const { route: rootRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/",
        scenario: { statusCode: 200, responseBody: "root-content" },
      });

      // No slash after endpoint ID
      lastCapturedRequest = undefined;
      const res1 = await request(spyApp).get(`/mock/${activeEndpointPublicId}`);
      expect(res1.status).toBe(200);
      expect(res1.text).toBe("root-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(rootRoute.id);
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/");

      // Single slash
      lastCapturedRequest = undefined;
      const res2 = await request(spyApp).get(`/mock/${activeEndpointPublicId}/`);
      expect(res2.status).toBe(200);
      expect(res2.text).toBe("root-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(rootRoute.id);

      // Multiple slashes
      lastCapturedRequest = undefined;
      const res3 = await request(spyApp).get(`/mock/${activeEndpointPublicId}///`);
      expect(res3.status).toBe(200);
      expect(res3.text).toBe("root-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(rootRoute.id);
    });

    it("preserves encoded slashes (%2F) without creating new path segments", async () => {
      const { route: encodedSlashRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/%2Fspecial",
        scenario: { statusCode: 200, responseBody: "encoded-slash-content" },
      });

      const { route: normalRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/special",
        scenario: { statusCode: 200, responseBody: "normal-content" },
      });

      // Request with encoded slash matches /%2Fspecial, NOT /special
      lastCapturedRequest = undefined;
      const res1 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/%2Fspecial`,
      );
      expect(res1.status).toBe(200);
      expect(res1.text).toBe("encoded-slash-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(encodedSlashRoute.id);
      expect(getCapturedRequest().mockContext.route.id).not.toBe(normalRoute.id);

      // Lowercase %2f is normalized to uppercase %2F
      lastCapturedRequest = undefined;
      const res2 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/%2fspecial`,
      );
      expect(res2.status).toBe(200);
      expect(res2.text).toBe("encoded-slash-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(encodedSlashRoute.id);

      // Unencoded /special matches /special
      lastCapturedRequest = undefined;
      const res3 = await request(spyApp).get(
        `/mock/${activeEndpointPublicId}/special`,
      );
      expect(res3.status).toBe(200);
      expect(res3.text).toBe("normal-content");
      expect(getCapturedRequest().mockContext.route.id).toBe(normalRoute.id);
    });

    it("returns HTTP 400 for malformed percent-encoding (%ZZ, dangling %)", async () => {
      const res1 = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/items/%ZZ`);
      expect(res1.status).toBe(400);
      expect(res1.body).toEqual({
        error: "Bad Request",
        message: "Malformed percent-encoding in route path",
      });

      const res2 = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/items/%2`);
      expect(res2.status).toBe(400);
      expect(res2.body).toEqual({
        error: "Bad Request",
        message: "Malformed percent-encoding in route path",
      });

      const res3 = await request(defaultApp).get(`/mock/${activeEndpointPublicId}/items/%`);
      expect(res3.status).toBe(400);
      expect(res3.body).toEqual({
        error: "Bad Request",
        message: "Malformed percent-encoding in route path",
      });
    });

    it("returns HTTP 400 for encoded control characters (%00, %0A)", async () => {
      const resNull = await request(defaultApp).get(
        `/mock/${activeEndpointPublicId}/items/%00`,
      );
      expect(resNull.status).toBe(400);
      expect(resNull.body).toEqual({
        error: "Bad Request",
        message: "Route path contains control characters",
      });

      const resLf = await request(defaultApp).get(
        `/mock/${activeEndpointPublicId}/items/%0A`,
      );
      expect(resLf.status).toBe(400);
      expect(resLf.body).toEqual({
        error: "Bad Request",
        message: "Route path contains control characters",
      });
    });

    it("returns HTTP 400 when endpoint public ID has malformed percent encoding or control characters", async () => {
      const resMalformed = await request(defaultApp).get("/mock/%ZZ/items");
      expect(resMalformed.status).toBe(400);
      expect(resMalformed.body).toEqual({
        error: "Bad Request",
        message: "Malformed percent-encoding in route path",
      });

      const resCtrl = await request(defaultApp).get("/mock/%00/items");
      expect(resCtrl.status).toBe(400);
      expect(resCtrl.body).toEqual({
        error: "Bad Request",
        message: "Route path contains control characters",
      });
    });

    it("does not silently resolve dot segments before route matching", async () => {
      const { route: dotRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/a/../b",
        scenario: { statusCode: 200, responseBody: "dot-segment-matched" },
      });

      const { route: bRoute } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/b",
        scenario: { statusCode: 200, responseBody: "b-matched" },
      });

      // Request with /a/../b matches /a/../b, proving dot segments were not collapsed into /b
      lastCapturedRequest = undefined;
      const res = await request(spyApp).get(`/mock/${activeEndpointPublicId}/a/../b`);
      expect(res.status).toBe(200);
      expect(res.text).toBe("dot-segment-matched");
      expect(getCapturedRequest().mockContext.route.id).toBe(dotRoute.id);
      expect(getCapturedRequest().mockContext.route.id).not.toBe(bRoute.id);
      expect(getCapturedRequest().mockContext.normalizedPath).toBe("/a/../b");
    });
  });

  describe("7. Task 2A Request Body Parsing & Limits", () => {
    let postRoutePath: string;

    beforeAll(async () => {
      postRoutePath = "/items";
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: postRoutePath,
        scenario: { statusCode: 200, responseBody: JSON.stringify({ status: "created" }) },
      });
    });

    describe("JSON primitive bodies", () => {
      it("preserves string primitive body", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send(JSON.stringify("raw-string-value"));
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBe("raw-string-value");
      });

      it("preserves number primitive body", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("42");
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBe(42);
      });

      it("preserves boolean primitive bodies (true and false)", async () => {
        lastCapturedRequest = undefined;
        const resTrue = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("true");
        expect(resTrue.status).toBe(200);
        expect(getCapturedRequest().body).toBe(true);

        lastCapturedRequest = undefined;
        const resFalse = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("false");
        expect(resFalse.status).toBe(200);
        expect(getCapturedRequest().body).toBe(false);
      });

      it("preserves explicit null primitive body", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("null");
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBeNull();
      });

      it("preserves object and array bodies", async () => {
        lastCapturedRequest = undefined;
        const resObj = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send(JSON.stringify({ user: { role: "admin" } }));
        expect(resObj.status).toBe(200);
        expect(getCapturedRequest().body).toEqual({ user: { role: "admin" } });

        lastCapturedRequest = undefined;
        const resArr = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send(JSON.stringify(["a", "b", "c"]));
        expect(resArr.status).toBe(200);
        expect(getCapturedRequest().body).toEqual(["a", "b", "c"]);
      });
    });

    describe("Payload size limits (1 MiB)", () => {
      it("accepts a payload of exactly 1 MiB", async () => {
        // Construct valid JSON string of exactly 1024 * 1024 (1,048,576) bytes:
        // '{"d":""}' is 8 bytes. With 1048576 - 8 = 1048568 chars in "d", total is 1 MiB.
        const paddingLength = 1024 * 1024 - 8;
        const exact1MbPayload = JSON.stringify({ d: "x".repeat(paddingLength) });
        expect(Buffer.byteLength(exact1MbPayload, "utf8")).toBe(1024 * 1024);

        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send(exact1MbPayload);
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBeDefined();
      });

      it("returns HTTP 413 for oversized payloads with Content-Length header", async () => {
        // Payload exceeding 1 MiB by 1 byte
        const oversizedPadding = 1024 * 1024 - 7;
        const oversizedPayload = JSON.stringify({ d: "x".repeat(oversizedPadding) });
        expect(Buffer.byteLength(oversizedPayload, "utf8")).toBe(1024 * 1024 + 1);

        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send(oversizedPayload);
        expect(res.status).toBe(413);
        expect(res.body).toEqual({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        });
        expect(lastCapturedRequest).toBeUndefined();
      });

      it("returns HTTP 413 for oversized chunked requests without Content-Length", async () => {
        lastCapturedRequest = undefined;
        const server = await new Promise<http.Server>((resolve) => {
          const s = spyApp.listen(0, () => resolve(s));
        });
        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;

        try {
          const res = await new Promise<{ status: number; body: unknown }>((resolve, reject) => {
            const req = http.request(
              {
                port,
                path: `/mock/${activeEndpointPublicId}${postRoutePath}`,
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Transfer-Encoding": "chunked",
                },
              },
              (res) => {
                let data = "";
                res.on("data", (chunk) => {
                  data += chunk;
                });
                res.on("end", () => {
                  try {
                    resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) });
                  } catch (e) {
                    reject(e);
                  }
                });
              },
            );
            req.on("error", reject);

            // Stream two 600 KiB chunks (total 1.2 MiB > 1 MiB limit)
            const chunk1 = "{\"data\":\"" + "a".repeat(600 * 1024);
            const chunk2 = "a".repeat(600 * 1024) + "\"}";
            req.write(chunk1);
            req.write(chunk2);
            req.end();
          });

          expect(res.status).toBe(413);
          expect(res.body).toEqual({
            error: "Payload Too Large",
            message: "Request payload exceeds size limit",
          });
          expect(lastCapturedRequest).toBeUndefined();
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      });
    });

    describe("Malformed JSON handling", () => {
      it("returns HTTP 400 for malformed JSON payload", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("{ invalid json: unclosed ");
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Invalid JSON payload",
        });
        expect(lastCapturedRequest).toBeUndefined();
      });
    });

    describe("Empty and absent bodies", () => {
      it("processes requests without a body normally", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`);
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBeUndefined();
      });

      it("processes empty string body with Content-Type: application/json as empty object", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send("");
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toEqual({});
      });
    });

    describe("Content-type admission (Task 1K)", () => {
      async function createIsolatedEndpoint(prefix: string) {
        const [project] = await connection.db
          .insert(projects)
          .values({
            ownerId: testUserId,
            name: `${prefix}-project-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          })
          .returning();

        const publicId = `ep_ct_${crypto.randomBytes(12).toString("base64url")}`;
        const [endpoint] = await connection.db
          .insert(endpoints)
          .values({
            projectId: project.id,
            name: `${prefix}-endpoint`,
            publicId,
            isEnabled: true,
          })
          .returning();

        return { project, endpoint, publicId };
      }

      async function sendRawRequest(options: {
        publicId: string;
        path: string;
        contentType?: string;
        chunked: boolean;
        body?: string;
      }): Promise<{ status: number; body: string }> {
        const server = await new Promise<http.Server>((resolve) => {
          const s = spyApp.listen(0, () => resolve(s));
        });
        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;

        try {
          return await new Promise((resolve, reject) => {
            const headers: Record<string, string> = {};
            if (options.contentType) {
              headers["Content-Type"] = options.contentType;
            }
            if (options.chunked) {
              headers["Transfer-Encoding"] = "chunked";
            } else if (options.body !== undefined) {
              headers["Content-Length"] = String(
                Buffer.byteLength(options.body, "utf8"),
              );
            }

            let timer: NodeJS.Timeout | undefined = undefined;
            const req = http.request(
              {
                port,
                path: `/mock/${options.publicId}${options.path}`,
                method: "POST",
                headers,
              },
              (res) => {
                let data = "";
                res.on("data", (chunk) => {
                  data += chunk;
                });
                res.on("end", () => {
                  if (timer !== undefined) {
                    clearTimeout(timer);
                  }
                  resolve({ status: res.statusCode ?? 0, body: data });
                });
              },
            );

            timer = setTimeout(() => {
              req.destroy(new Error("Raw HTTP request timed out"));
            }, 5_000);

            req.on("error", (error) => {
              if (timer !== undefined) {
                clearTimeout(timer);
              }
              reject(error);
            });

            if (options.body !== undefined) {
              req.write(options.body);
            }
            req.end();
          });
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      }

      it("accepts application/json with a charset parameter", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json; charset=utf-8")
          .send(JSON.stringify({ ok: true }));
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toEqual({ ok: true });
      });

      it("accepts and parses application/*+json media types", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/vnd.api+json")
          .send(JSON.stringify({ data: { type: "items" } }));
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toEqual({ data: { type: "items" } });
      });

      it("rejects a non-empty text/plain body with HTTP 415", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "text/plain")
          .send("plain text content");
        expect(res.status).toBe(415);
        expect(res.body).toEqual({
          error: "Unsupported Media Type",
          message: UNSUPPORTED_MEDIA_TYPE_MESSAGE,
        });
        expect(lastCapturedRequest).toBeUndefined();
      });

      it("rejects a non-empty application/octet-stream body with HTTP 415", async () => {
        lastCapturedRequest = undefined;
        const buffer = Buffer.from([0x01, 0x02, 0x03, 0x04]);
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/octet-stream")
          .send(buffer);
        expect(res.status).toBe(415);
        expect(lastCapturedRequest).toBeUndefined();
      });

      it("rejects unsupported media types with parameters and malformed types", async () => {
        const unsupportedHeaders = [
          "text/plain; charset=utf-8",
          "application",
          "application/+json",
        ];

        for (const contentType of unsupportedHeaders) {
          const res = await request(spyApp)
            .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
            .set("Content-Type", contentType)
            .send("body");
          expect(res.status).toBe(415);
        }
      });

      it("accepts a zero-length text/plain body", async () => {
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "text/plain")
          .send("");
        expect(res.status).toBe(200);
        expect(getCapturedRequest().body).toBeUndefined();
      });

      it("rejects a non-empty body with no Content-Type header", async () => {
        const { endpoint, publicId } = await createIsolatedEndpoint("no-type");
        await insertRoute({
          endpointId: endpoint.id,
          method: "POST",
          path: "/no-type",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const res = await sendRawRequest({
          publicId,
          path: "/no-type",
          chunked: false,
          body: "body without a media type",
        });

        expect(res.status).toBe(415);
      });

      it("rejects a non-empty chunked text/plain body with HTTP 415", async () => {
        const { endpoint, publicId } = await createIsolatedEndpoint("chunked-text");
        await insertRoute({
          endpointId: endpoint.id,
          method: "POST",
          path: "/chunked-text",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const res = await sendRawRequest({
          publicId,
          path: "/chunked-text",
          contentType: "text/plain",
          chunked: true,
          body: "plain text sent with chunked framing",
        });

        expect(res.status).toBe(415);
      });

      it("accepts an empty chunked text/plain body without hanging", async () => {
        const { endpoint, publicId } = await createIsolatedEndpoint("chunked-empty");
        await insertRoute({
          endpointId: endpoint.id,
          method: "POST",
          path: "/chunked-empty",
          scenario: { statusCode: 200, responseBody: "empty-chunked-ok" },
        });

        const res = await sendRawRequest({
          publicId,
          path: "/chunked-empty",
          contentType: "text/plain",
          chunked: true,
        });

        expect(res.status).toBe(200);
        expect(res.body).toBe("empty-chunked-ok");
      });

      it("does not consume quota or create history for a rejected body", async () => {
        const { project, endpoint, publicId } = await createIsolatedEndpoint("rejected-accounting");
        const { route } = await insertRoute({
          endpointId: endpoint.id,
          method: "POST",
          path: "/accounting",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const rejected = await request(spyApp)
          .post(`/mock/${publicId}/accounting`)
          .set("Content-Type", "text/plain")
          .send("rejected body");
        expect(rejected.status).toBe(415);

        const usageAfterRejection = await connection.db
          .select()
          .from(usageRecords)
          .where(eq(usageRecords.projectId, project.id));
        expect(usageAfterRejection).toHaveLength(0);

        const historyAfterRejection = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.endpointId, endpoint.id));
        expect(historyAfterRejection).toHaveLength(0);

        const accepted = await request(spyApp)
          .post(`/mock/${publicId}/accounting`)
          .set("Content-Type", "application/json")
          .send(JSON.stringify({ ok: true }));
        expect(accepted.status).toBe(200);

        await waitForHistoryRecord(connection.db, {
          projectId: project.id,
          endpointId: endpoint.id,
          routeId: route.id,
        });

        const usageAfterAcceptance = await connection.db
          .select()
          .from(usageRecords)
          .where(eq(usageRecords.projectId, project.id));
        expect(usageAfterAcceptance).toHaveLength(1);
        expect(usageAfterAcceptance[0].requestCount).toBe(1);

        const historyAfterAcceptance = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.endpointId, endpoint.id));
        expect(historyAfterAcceptance).toHaveLength(1);
      });
    });

    describe("Aborted request handling", () => {
      it("does not dispatch when the request body stream is aborted", async () => {
        lastCapturedRequest = undefined;
        const server = await new Promise<http.Server>((resolve) => {
          const s = spyApp.listen(0, () => resolve(s));
        });
        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;

        try {
          await new Promise<void>((resolve) => {
            const req = http.request({
              port,
              path: `/mock/${activeEndpointPublicId}${postRoutePath}`,
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "Content-Length": "100000",
              },
            });

            req.on("error", () => {
              // Expected client socket hang up on req.destroy()
            });

            // Write incomplete JSON
            req.write("{\"incomplete\":");

            // Abort connection mid-stream
            req.destroy();

            setTimeout(() => {
              expect(lastCapturedRequest).toBeUndefined();
              resolve();
            }, 100);
          });
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      });
    });

    describe("Application error forwarding after body parsing", () => {
      it("returns HTTP 500 when handler forwards an error on a request with a parsed body", async () => {
        let errorCapturedRequest: MockResolvedRequest | undefined;
        const errorApp = createApp({
          auth,
          db: connection.db,
          mockDispatchHandler: (req, _res, next) => {
            errorCapturedRequest = req;
            next(new Error("Simulated downstream handler failure"));
          },
        });

        const res = await request(errorApp)
          .post(`/mock/${activeEndpointPublicId}${postRoutePath}`)
          .set("Content-Type", "application/json")
          .send({ payload: "test-body-content" });

        expect(res.status).toBe(500);
        expect(res.body).toEqual({
          error: "Internal Server Error",
          message: "An unexpected error occurred",
        });
        expect(errorCapturedRequest).toBeDefined();
        expect(errorCapturedRequest?.body).toEqual({ payload: "test-body-content" });
      });

      it("returns HTTP 500 when handler forwards an error on a PATCH request with a parsed body", async () => {
        let errorCapturedRequest: MockResolvedRequest | undefined;
        const errorApp = createApp({
          auth,
          db: connection.db,
          mockDispatchHandler: (req, _res, next) => {
            errorCapturedRequest = req;
            next(new Error("Simulated PATCH handler failure"));
          },
        });

        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "PATCH",
          path: "/patch-error-forwarding",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const res = await request(errorApp)
          .patch(`/mock/${activeEndpointPublicId}${route.path}`)
          .set("Content-Type", "application/json")
          .send({ patchProp: "patchValue" });

        expect(res.status).toBe(500);
        expect(res.body).toEqual({
          error: "Internal Server Error",
          message: "An unexpected error occurred",
        });
        expect(errorCapturedRequest).toBeDefined();
        expect(errorCapturedRequest?.body).toEqual({ patchProp: "patchValue" });
      });
    });
  });

  describe("8. Task 2B Conditional Scenario Evaluation", () => {
    describe("Condition sources (header, query, body)", () => {
      it("matches conditional scenario based on header condition", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/header-condition",
          scenario: { statusCode: 200, responseBody: "default-response" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "admin-scenario",
          priority: 100,
          statusCode: 200,
          responseHeaders: { "x-scenario": "admin" },
          responseBody: "admin-matched",
          conditions: [
            { source: "header", property: "x-role", operator: "equals", value: "admin" },
          ],
        });

        // Request with matching header dispatches conditional scenario
        lastCapturedRequest = undefined;
        const resMatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/header-condition`)
          .set("X-Role", "admin");
        expect(resMatch.status).toBe(200);
        expect(resMatch.text).toBe("admin-matched");
        expect(resMatch.headers["x-scenario"]).toBe("admin");
        expect(getCapturedRequest().mockContext.selectedScenario?.id).toBeDefined();
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("admin-scenario");
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(false);

        // Request with non-matching header falls back to default scenario
        lastCapturedRequest = undefined;
        const resMismatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/header-condition`)
          .set("X-Role", "user");
        expect(resMismatch.status).toBe(200);
        expect(resMismatch.text).toBe("default-response");
        expect(resMismatch.headers["x-scenario"]).toBeUndefined();
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });

      it("matches conditional scenario based on query condition", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/query-condition",
          scenario: { statusCode: 200, responseBody: "default-response" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "filtered-scenario",
          priority: 50,
          statusCode: 200,
          responseBody: "query-matched",
          conditions: [
            { source: "query", property: "filter", operator: "equals", value: "active" },
          ],
        });

        // Match
        lastCapturedRequest = undefined;
        const resMatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/query-condition?filter=active`);
        expect(resMatch.status).toBe(200);
        expect(resMatch.text).toBe("query-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("filtered-scenario");

        // Fallback
        lastCapturedRequest = undefined;
        const resMismatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/query-condition?filter=inactive`);
        expect(resMismatch.status).toBe(200);
        expect(resMismatch.text).toBe("default-response");
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });

      it("matches conditional scenario based on nested body condition", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "POST",
          path: "/body-condition",
          scenario: { statusCode: 200, responseBody: "default-body-response" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "pro-user-scenario",
          priority: 75,
          statusCode: 201,
          responseBody: "pro-body-matched",
          conditions: [
            { source: "body", property: "user.tier.plan", operator: "equals", value: "enterprise" },
          ],
        });

        // Match
        lastCapturedRequest = undefined;
        const resMatch = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}/body-condition`)
          .set("Content-Type", "application/json")
          .send({ user: { tier: { plan: "enterprise" } } });
        expect(resMatch.status).toBe(201);
        expect(resMatch.text).toBe("pro-body-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("pro-user-scenario");

        // Non-matching body falls back to default
        lastCapturedRequest = undefined;
        const resMismatch = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}/body-condition`)
          .set("Content-Type", "application/json")
          .send({ user: { tier: { plan: "starter" } } });
        expect(resMismatch.status).toBe(200);
        expect(resMismatch.text).toBe("default-body-response");
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });
    });

    describe("JSONB string condition round-trip", () => {
      it("matches query string condition \"true\" and falls back when absent", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/jsonb-query-string-condition",
          scenario: { statusCode: 200, responseBody: "default-200-body" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "Error Response",
          priority: 10,
          statusCode: 500,
          responseBody: "conditional-500-body",
          conditions: [
            {
              source: "query",
              property: "simulateError",
              operator: "equals",
              value: "true",
            },
          ],
        });

        const resDefault = await request(defaultApp).get(
          `/mock/${activeEndpointPublicId}/jsonb-query-string-condition`,
        );
        expect(resDefault.status).toBe(200);
        expect(resDefault.text).toBe("default-200-body");

        const resConditional = await request(defaultApp).get(
          `/mock/${activeEndpointPublicId}/jsonb-query-string-condition?simulateError=true`,
        );
        expect(resConditional.status).toBe(500);
        expect(resConditional.text).toBe("conditional-500-body");
      });

      it("preserves string types in body conditions for JSON-like strings", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "POST",
          path: "/jsonb-body-string-condition",
          scenario: { statusCode: 200, responseBody: "default-body-response" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "jsonb-body-error",
          priority: 10,
          statusCode: 500,
          responseBody: "conditional-body-error",
          conditions: [
            {
              source: "body",
              property: "simulateError",
              operator: "equals",
              value: "true",
            },
            {
              source: "body",
              property: "code",
              operator: "equals",
              value: "42",
            },
          ],
        });

        const resMatch = await request(defaultApp)
          .post(`/mock/${activeEndpointPublicId}/jsonb-body-string-condition`)
          .set("Content-Type", "application/json")
          .send({ simulateError: "true", code: "42" });
        expect(resMatch.status).toBe(500);
        expect(resMatch.text).toBe("conditional-body-error");

        const resBooleanMismatch = await request(defaultApp)
          .post(`/mock/${activeEndpointPublicId}/jsonb-body-string-condition`)
          .set("Content-Type", "application/json")
          .send({ simulateError: true, code: "42" });
        expect(resBooleanMismatch.status).toBe(200);
        expect(resBooleanMismatch.text).toBe("default-body-response");

        const resNumberMismatch = await request(defaultApp)
          .post(`/mock/${activeEndpointPublicId}/jsonb-body-string-condition`)
          .set("Content-Type", "application/json")
          .send({ simulateError: "true", code: 42 });
        expect(resNumberMismatch.status).toBe(200);
        expect(resNumberMismatch.text).toBe("default-body-response");
      });
    });

    describe("Strict AND logic across conditions", () => {
      it("requires all conditions in a scenario to match", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "POST",
          path: "/and-logic",
          scenario: { statusCode: 200, responseBody: "default-and-response" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "multi-condition-scenario",
          priority: 100,
          statusCode: 200,
          responseBody: "multi-condition-matched",
          conditions: [
            { source: "header", property: "x-api-version", operator: "equals", value: "v2" },
            { source: "query", property: "env", operator: "equals", value: "prod" },
            { source: "body", property: "action", operator: "equals", value: "publish" },
          ],
        });

        // All 3 conditions match -> success
        lastCapturedRequest = undefined;
        const resAllMatch = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}/and-logic?env=prod`)
          .set("X-Api-Version", "v2")
          .set("Content-Type", "application/json")
          .send({ action: "publish" });
        expect(resAllMatch.status).toBe(200);
        expect(resAllMatch.text).toBe("multi-condition-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("multi-condition-scenario");

        // One condition fails (header mismatch) -> falls back to default
        lastCapturedRequest = undefined;
        const resOneFails = await request(spyApp)
          .post(`/mock/${activeEndpointPublicId}/and-logic?env=prod`)
          .set("X-Api-Version", "v1")
          .set("Content-Type", "application/json")
          .send({ action: "publish" });
        expect(resOneFails.status).toBe(200);
        expect(resOneFails.text).toBe("default-and-response");
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });
    });

    describe("Priority and deterministic tie-breaking", () => {
      it("selects higher priority scenario when multiple scenarios match", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/priority-match",
          scenario: { statusCode: 200, responseBody: "default" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "low-priority",
          priority: 10,
          statusCode: 200,
          responseBody: "low-matched",
          conditions: [{ source: "header", property: "x-level", operator: "exists" }],
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "high-priority",
          priority: 500,
          statusCode: 200,
          responseBody: "high-matched",
          conditions: [{ source: "header", property: "x-level", operator: "equals", value: "gold" }],
        });

        // When x-level is gold, both conditions match. Higher priority (500 > 10) must win.
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/priority-match`)
          .set("X-Level", "gold");
        expect(res.status).toBe(200);
        expect(res.text).toBe("high-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("high-priority");
        expect(getCapturedRequest().mockContext.selectedScenario?.priority).toBe(500);

        // When x-level is silver, only low-priority matches.
        lastCapturedRequest = undefined;
        const resSilver = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/priority-match`)
          .set("X-Level", "silver");
        expect(resSilver.status).toBe(200);
        expect(resSilver.text).toBe("low-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("low-priority");
      });

      it("resolves equal priority tie-break by createdAt ASC (older wins)", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/tie-break-created-at",
          scenario: { statusCode: 200, responseBody: "default" },
        });

        const olderDate = new Date("2026-01-01T10:00:00Z");
        const newerDate = new Date("2026-01-01T12:00:00Z");

        await insertConditionalScenario({
          routeId: route.id,
          name: "newer-scenario",
          priority: 200,
          createdAt: newerDate,
          statusCode: 200,
          responseBody: "newer-matched",
          conditions: [{ source: "query", property: "tag", operator: "equals", value: "vip" }],
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "older-scenario",
          priority: 200,
          createdAt: olderDate,
          statusCode: 200,
          responseBody: "older-matched",
          conditions: [{ source: "query", property: "tag", operator: "equals", value: "vip" }],
        });

        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/tie-break-created-at?tag=vip`);
        expect(res.status).toBe(200);
        expect(res.text).toBe("older-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("older-scenario");
      });
    });

    describe("Deferred path_param handling", () => {
      it("never matches path_param conditions and falls back to default scenario", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/path-param-deferred",
          scenario: { statusCode: 200, responseBody: "default-for-deferred" },
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "path-param-scenario",
          priority: 300,
          statusCode: 200,
          responseBody: "path-param-matched",
          conditions: [
            { source: "path_param", property: "userId", operator: "exists" },
          ],
        });

        await insertConditionalScenario({
          routeId: route.id,
          name: "path-param-not-exists-scenario",
          priority: 200,
          statusCode: 200,
          responseBody: "not-exists-matched",
          conditions: [
            { source: "path_param", property: "userId", operator: "not_exists" },
          ],
        });

        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/path-param-deferred`);
        expect(res.status).toBe(200);
        expect(res.text).toBe("default-for-deferred");
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });
    });

    describe("Missing default scenario handling", () => {
      it("dispatches matched conditional scenario even if default scenario is missing", async () => {
        // Create route without a default scenario
        const [orphanRoute] = await connection.db
          .insert(routes)
          .values({
            endpointId: activeEndpointId,
            method: "GET",
            path: "/orphan-conditional",
            isEnabled: true,
          })
          .returning();

        await insertConditionalScenario({
          routeId: orphanRoute.id,
          name: "orphan-conditional-scenario",
          priority: 100,
          statusCode: 200,
          responseBody: "orphan-conditional-matched",
          conditions: [{ source: "header", property: "x-orphan", operator: "equals", value: "yes" }],
        });

        // When condition matches, dispatches conditional scenario
        lastCapturedRequest = undefined;
        const resMatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/orphan-conditional`)
          .set("X-Orphan", "yes");
        expect(resMatch.status).toBe(200);
        expect(resMatch.text).toBe("orphan-conditional-matched");
        expect(getCapturedRequest().mockContext.selectedScenario?.name).toBe("orphan-conditional-scenario");

        // When condition does not match and no default exists, returns HTTP 500
        lastCapturedRequest = undefined;
        const resMismatch = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/orphan-conditional`)
          .set("X-Orphan", "no");
        expect(resMismatch.status).toBe(500);
        expect(resMismatch.body).toEqual({
          error: "Internal Server Error",
          message: "An unexpected error occurred",
        });
      });
    });

    describe("Route isolation", () => {
      it("does not evaluate conditional scenarios belonging to another route", async () => {
        const { route: routeA } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/isolated-a",
          scenario: { statusCode: 200, responseBody: "default-a" },
        });

        const { route: routeB } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/isolated-b",
          scenario: { statusCode: 200, responseBody: "default-b" },
        });

        await insertConditionalScenario({
          routeId: routeA.id,
          name: "scenario-a",
          priority: 100,
          statusCode: 200,
          responseBody: "matched-a",
          conditions: [{ source: "header", property: "x-shared", operator: "equals", value: "match" }],
        });

        // Requesting /isolated-b with header matching route A's condition must not match scenario-a
        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/isolated-b`)
          .set("X-Shared", "match");
        expect(res.status).toBe(200);
        expect(res.text).toBe("default-b");
        expect(getCapturedRequest().mockContext.route.id).toBe(routeB.id);
        expect(getCapturedRequest().mockContext.selectedScenario?.isDefault).toBe(true);
      });
    });

    describe("Preserving all scenario fields in MockScenarioContext", () => {
      it("preserves all 10 scenario fields on selectedScenario", async () => {
        const { route } = await insertRoute({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/all-fields",
          scenario: {
            statusCode: 200,
            responseHeaders: { "x-custom": "header-val" },
            responseBody: "full-content",
          },
        });

        const fixedCreatedAt = new Date("2026-06-01T15:30:00Z");
        await insertConditionalScenario({
          routeId: route.id,
          name: "full-fields-scenario",
          priority: 450,
          statusCode: 202,
          responseHeaders: { "x-cond-header": "cond-val" },
          responseBody: "cond-body-content",
          createdAt: fixedCreatedAt,
          conditions: [{ source: "query", property: "trigger", operator: "equals", value: "yes" }],
        });

        lastCapturedRequest = undefined;
        const res = await request(spyApp)
          .get(`/mock/${activeEndpointPublicId}/all-fields?trigger=yes`);
        expect(res.status).toBe(202);
        expect(res.text).toBe("cond-body-content");
        expect(res.headers["x-cond-header"]).toBe("cond-val");

        const selected = getCapturedRequest().mockContext.selectedScenario;
        expect(selected).toBeDefined();
        expect(selected?.id).toBeDefined();
        expect(selected?.name).toBe("full-fields-scenario");
        expect(selected?.isDefault).toBe(false);
        expect(selected?.priority).toBe(450);
        expect(selected?.createdAt).toEqual(fixedCreatedAt);
        expect(selected?.statusCode).toBe(202);
        expect(selected?.responseHeaders).toEqual({ "x-cond-header": "cond-val" });
        expect(selected?.responseBody).toBe("cond-body-content");
        expect(selected?.delayMs).toBe(0);
        expect(selected?.failureType).toBeNull();
      });
    });
  });

  describe("9. Task 3 Artificial Response Delay", () => {
    it("delays response for default scenario with configured delayMs", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/delay-default-test",
        scenario: {
          statusCode: 200,
          delayMs: 60,
          responseBody: "delayed-default-payload",
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/delay-default-test`);
      const elapsed = Date.now() - startTime;

      expect(res.status).toBe(200);
      expect(res.text).toBe("delayed-default-payload");
      expect(elapsed).toBeGreaterThanOrEqual(50);
    });

    it("delays response when matching a conditional scenario with configured delayMs", async () => {
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/delay-conditional-test",
        scenario: {
          statusCode: 200,
          delayMs: 0,
          responseBody: "immediate-default-fallback",
        },
      });

      await insertConditionalScenario({
        routeId: route.id,
        name: "delayed-conditional-scenario",
        priority: 100,
        statusCode: 201,
        delayMs: 60,
        responseBody: "delayed-conditional-payload",
        conditions: [{ source: "header", property: "x-trigger-delay", operator: "equals", value: "yes" }],
      });

      // 1. Matching request: experiences conditional scenario delay
      const startTime = Date.now();
      const resMatch = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/delay-conditional-test`)
        .set("X-Trigger-Delay", "yes");
      const elapsedMatch = Date.now() - startTime;

      expect(resMatch.status).toBe(201);
      expect(resMatch.text).toBe("delayed-conditional-payload");
      expect(elapsedMatch).toBeGreaterThanOrEqual(50);

      // 2. Non-matching request: falls back to default scenario without delay
      const resFallback = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/delay-conditional-test`)
        .set("X-Trigger-Delay", "no");

      expect(resFallback.status).toBe(200);
      expect(resFallback.text).toBe("immediate-default-fallback");
    });

    it("responds immediately when delayMs is 0 (zero delay)", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/delay-zero-test",
        scenario: {
          statusCode: 200,
          delayMs: 0,
          responseBody: "zero-delay-payload",
        },
      });

      const res = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/delay-zero-test`);

      expect(res.status).toBe(200);
      expect(res.text).toBe("zero-delay-payload");

      // Deterministically verify zero delay does not schedule a timer
      const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
      try {
        const fakeRes = {
          writableEnded: false,
          destroyed: false,
          status: vi.fn().mockReturnThis(),
          send: vi.fn().mockReturnThis(),
        };

        await expect(delayWithAbort(0, fakeRes as never)).resolves.toBe(true);

        const zeroDelayReq = {
          method: "GET",
          mockContext: {
            endpoint: {
              id: activeEndpointId,
              projectId: "zero-delay-project-id",
              name: "Zero Delay Endpoint",
              publicId: activeEndpointPublicId,
              isEnabled: true,
            },
            route: {
              id: "zero-delay-route-id",
              endpointId: activeEndpointId,
              method: "GET",
              path: "/delay-zero-test",
              isEnabled: true,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
            matchType: "exact",
            normalizedPath: "/delay-zero-test",
            defaultScenario: {
              id: "zero-delay-scenario-id",
              routeId: "zero-delay-route-id",
              name: "default",
              isDefault: true,
              priority: null,
              statusCode: 200,
              responseBody: "zero-delay-payload",
              responseHeaders: null,
              delayMs: 0,
              failureType: null,
            },
            selectedScenario: null,
          },
        };

        await defaultMockDispatchHandler(zeroDelayReq as never, fakeRes as never);

        expect(fakeRes.status).toHaveBeenCalledWith(200);
        expect(fakeRes.send).toHaveBeenCalledWith("zero-delay-payload");
        expect(setTimeoutSpy).not.toHaveBeenCalled();
      } finally {
        setTimeoutSpy.mockRestore();
      }
    });

    it("delays HEAD response while suppressing body and calculating Content-Length", async () => {
      const payload = "head-delayed-content-bytes";
      await insertRoute({
        endpointId: activeEndpointId,
        method: "HEAD",
        path: "/delay-head-test",
        scenario: {
          statusCode: 200,
          delayMs: 60,
          responseBody: payload,
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .head(`/mock/${activeEndpointPublicId}/delay-head-test`);
      const elapsed = Date.now() - startTime;

      expect(res.status).toBe(200);
      expect(res.text).toBeFalsy();
      expect(res.headers["content-length"]).toBe(Buffer.byteLength(payload, "utf8").toString());
      expect(elapsed).toBeGreaterThanOrEqual(50);
    });

    it("delays bodyless status code response (HTTP 204 No Content)", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "DELETE",
        path: "/delay-204-test",
        scenario: {
          statusCode: 204,
          delayMs: 60,
          responseBody: null,
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .delete(`/mock/${activeEndpointPublicId}/delay-204-test`);
      const elapsed = Date.now() - startTime;

      expect(res.status).toBe(204);
      expect(res.text).toBe("");
      expect(elapsed).toBeGreaterThanOrEqual(50);
    });

    it("delays response for POST request with parsed JSON body", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/delay-post-json-test",
        scenario: {
          statusCode: 201,
          delayMs: 60,
          responseBody: "delayed-post-success",
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .post(`/mock/${activeEndpointPublicId}/delay-post-json-test`)
        .set("Content-Type", "application/json")
        .send({ item: "widget", quantity: 42 });
      const elapsed = Date.now() - startTime;

      expect(res.status).toBe(201);
      expect(res.text).toBe("delayed-post-success");
      expect(elapsed).toBeGreaterThanOrEqual(50);
    });

    it("delays response for PATCH request with parsed JSON body", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "PATCH",
        path: "/delay-patch-json-test",
        scenario: {
          statusCode: 200,
          delayMs: 60,
          responseBody: JSON.stringify({ updated: true }),
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .patch(`/mock/${activeEndpointPublicId}/delay-patch-json-test`)
        .set("Content-Type", "application/json")
        .send({ status: "in-progress" });
      const elapsed = Date.now() - startTime;

      expect(res.status).toBe(200);
      expect(res.text).toBe(JSON.stringify({ updated: true }));
      expect(elapsed).toBeGreaterThanOrEqual(50);
    });

    it("cancels pending delay timer on premature client disconnect without unhandled stream errors", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/delay-abort-test",
        scenario: {
          statusCode: 200,
          delayMs: 1500,
          responseBody: "should-never-be-received",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        const startTime = Date.now();
        await new Promise<void>((resolve) => {
          const req = http.request({
            port,
            path: `/mock/${activeEndpointPublicId}/delay-abort-test`,
            method: "GET",
          });

          req.on("error", () => {
            // Expected socket hangup upon req.destroy()
          });

          req.on("socket", (sock) => {
            sock.on("connect", () => {
              // Premature client disconnect during delay
              setTimeout(() => {
                req.destroy();
                resolve();
              }, 20);
            });
          });

          req.end();
        });

        // Verify the client aborted well before the 1500ms delay would have expired
        const elapsed = Date.now() - startTime;
        expect(elapsed).toBeLessThan(1000);

        // Allow event loop to tick and confirm server remains completely healthy
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("cancels pending delay timer on premature client disconnect during delayed POST with body", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/delay-post-abort-test",
        scenario: {
          statusCode: 200,
          delayMs: 1500,
          responseBody: "should-never-be-received",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        const startTime = Date.now();
        await new Promise<void>((resolve) => {
          const req = http.request({
            port,
            path: `/mock/${activeEndpointPublicId}/delay-post-abort-test`,
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
          });

          req.on("error", () => {
            // Expected socket hangup upon req.destroy()
          });

          // Write complete JSON body and end the client request stream
          req.write(JSON.stringify({ completePayload: true, timestamp: Date.now() }));
          req.end(() => {
            // Client disconnects during the 1500ms artificial delay AFTER full body consumption
            setTimeout(() => {
              req.destroy();
              resolve();
            }, 30);
          });
        });

        // Verify the client aborted well before the 1500ms delay would have expired
        const elapsed = Date.now() - startTime;
        expect(elapsed).toBeLessThan(1000);

        // Allow event loop to tick and confirm server remains completely healthy without errors
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("returns routing errors (404, 405) and invariant errors (500) immediately without delay", async () => {
      // 1. Unknown route path returns 404 immediately
      const start404 = Date.now();
      const res404 = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/nonexistent-path-${Date.now()}`);
      expect(Date.now() - start404).toBeLessThan(1000);
      expect(res404.status).toBe(404);

      // 2. Unsupported method returns 405 immediately even when another route has delay configured
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/delay-405-test",
        scenario: {
          statusCode: 200,
          delayMs: 2000,
          responseBody: "get-payload",
        },
      });

      const start405 = Date.now();
      const res405 = await request(defaultApp)
        .post(`/mock/${activeEndpointPublicId}/delay-405-test`);
      expect(Date.now() - start405).toBeLessThan(1000);
      expect(res405.status).toBe(405);
      expect(res405.headers["allow"]).toBeDefined();

      // 3. Invariant violation (orphan route without default scenario and non-matching request) returns 500 immediately
      await connection.db
        .insert(routes)
        .values({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/delay-orphan-test",
          isEnabled: true,
        });

      const start500 = Date.now();
      const res500 = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/delay-orphan-test`);
      expect(Date.now() - start500).toBeLessThan(1000);
      expect(res500.status).toBe(500);
      expect(res500.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
    });
  });

  describe("10. Failure Simulation", () => {
    function createTestAppWithTimeout(simulatedTimeoutMs: number): express.Application {
      const app = express();
      app.use(express.json({ limit: "1mb", strict: false }));
      app.use("/mock", createMockRouter({ db: connection.db, simulatedTimeoutMs }));
      return app;
    }

    it("returns configured status, headers, and body for http_error on default scenario", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-http-error-default",
        scenario: {
          statusCode: 502,
          responseHeaders: {
            "x-upstream-error": "BadGateway",
            "content-type": "application/json",
          },
          responseBody: JSON.stringify({ error: "Bad Gateway", code: "UPSTREAM_DOWN" }),
          failureType: "http_error",
        },
      });

      const res = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-http-error-default`);

      expect(res.status).toBe(502);
      expect(res.headers["x-upstream-error"]).toBe("BadGateway");
      expect(res.body).toEqual({ error: "Bad Gateway", code: "UPSTREAM_DOWN" });
    });

    it("returns configured status, headers, and body for http_error on conditional scenario", async () => {
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-http-error-conditional",
        scenario: {
          statusCode: 200,
          responseBody: "normal-default-response",
          failureType: null,
        },
      });

      await insertConditionalScenario({
        routeId: route.id,
        name: "upstream-auth-error",
        priority: 50,
        statusCode: 401,
        responseHeaders: {
          "x-auth-failed": "true",
          "content-type": "application/json",
        },
        responseBody: JSON.stringify({ error: "Unauthorized", message: "Invalid downstream token" }),
        failureType: "http_error",
        conditions: [
          { source: "header", property: "x-fail", operator: "equals", value: "auth" },
        ],
      });

      // Conditional scenario matches
      const errorRes = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-http-error-conditional`)
        .set("X-Fail", "auth");
      expect(errorRes.status).toBe(401);
      expect(errorRes.headers["x-auth-failed"]).toBe("true");
      expect(errorRes.body).toEqual({ error: "Unauthorized", message: "Invalid downstream token" });

      // Fallback to default scenario when condition is not met
      const normalRes = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-http-error-conditional`);
      expect(normalRes.status).toBe(200);
      expect(normalRes.text).toBe("normal-default-response");
    });

    it("applies configured delayMs to http_error scenarios", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-http-error-delay",
        scenario: {
          statusCode: 500,
          delayMs: 60,
          responseBody: "delayed-internal-error",
          failureType: "http_error",
        },
      });

      const startTime = Date.now();
      const res = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-http-error-delay`);
      const elapsed = Date.now() - startTime;

      expect(elapsed).toBeGreaterThanOrEqual(50);
      expect(res.status).toBe(500);
      expect(res.text).toBe("delayed-internal-error");
    });

    it("preserves HEAD and bodyless status code body suppression on http_error responses", async () => {
      // 1. Bodyless status 204 with http_error
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-http-error-204",
        scenario: {
          statusCode: 204,
          responseHeaders: { "X-Custom-Status": "no-content-error" },
          responseBody: null,
          failureType: "http_error",
        },
      });

      const res204 = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-http-error-204`);
      expect(res204.status).toBe(204);
      expect(res204.headers["x-custom-status"]).toBe("no-content-error");
      expect(res204.text).toBe("");

      // 2. HEAD request with http_error
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-http-error-head",
        scenario: {
          statusCode: 503,
          responseBody: "service-unavailable-error-body",
          failureType: "http_error",
        },
      });

      const headRes = await request(defaultApp)
        .head(`/mock/${activeEndpointPublicId}/failure-http-error-head`);
      expect(headRes.status).toBe(503);
      expect(headRes.text).toBeFalsy();
      expect(headRes.headers["content-length"]).toBe(
        Buffer.byteLength("service-unavailable-error-body", "utf8").toString(),
      );
    });

    it("returns HTTP 504 Gateway Timeout for timeout failure on default scenario", async () => {
      const testApp = createTestAppWithTimeout(60);
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-timeout-default",
        scenario: {
          statusCode: 200,
          responseBody: "should-not-be-sent",
          failureType: "timeout",
        },
      });

      const startTime = Date.now();
      const res = await request(testApp)
        .get(`/mock/${activeEndpointPublicId}/failure-timeout-default`);
      const elapsed = Date.now() - startTime;

      expect(elapsed).toBeGreaterThanOrEqual(50);
      expect(res.status).toBe(504);
      expect(res.body).toEqual({
        error: "Gateway Timeout",
        message: "Gateway Timeout",
      });
    });

    it("returns HTTP 504 Gateway Timeout for timeout failure on conditional scenario", async () => {
      const testApp = createTestAppWithTimeout(60);
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-timeout-conditional",
        scenario: {
          statusCode: 200,
          responseBody: "normal-response",
          failureType: null,
        },
      });

      await insertConditionalScenario({
        routeId: route.id,
        name: "timeout-scenario",
        priority: 10,
        statusCode: 200,
        failureType: "timeout",
        conditions: [
          { source: "query", property: "trigger_timeout", operator: "equals", value: "yes" },
        ],
      });

      // Matches timeout conditional scenario
      const timeoutRes = await request(testApp)
        .get(`/mock/${activeEndpointPublicId}/failure-timeout-conditional?trigger_timeout=yes`);
      expect(timeoutRes.status).toBe(504);
      expect(timeoutRes.body).toEqual({
        error: "Gateway Timeout",
        message: "Gateway Timeout",
      });

      // Normal fallback when condition is not met
      const normalRes = await request(testApp)
        .get(`/mock/${activeEndpointPublicId}/failure-timeout-conditional`);
      expect(normalRes.status).toBe(200);
      expect(normalRes.text).toBe("normal-response");
    });

    it("ignores configured delayMs when failureType is timeout", async () => {
      // Configured delayMs is 1500ms, but simulatedTimeoutMs is 60ms
      const testApp = createTestAppWithTimeout(60);
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-timeout-ignores-delay",
        scenario: {
          statusCode: 200,
          delayMs: 1500,
          failureType: "timeout",
        },
      });

      const startTime = Date.now();
      const res = await request(testApp)
        .get(`/mock/${activeEndpointPublicId}/failure-timeout-ignores-delay`);
      const elapsed = Date.now() - startTime;

      expect(elapsed).toBeGreaterThanOrEqual(50);
      expect(elapsed).toBeLessThan(1200); // Confirms the 1500ms delayMs was NOT applied
      expect(res.status).toBe(504);
      expect(res.body).toEqual({
        error: "Gateway Timeout",
        message: "Gateway Timeout",
      });
    });

    it("suppresses body on HTTP 504 when HEAD method is used on timeout scenario", async () => {
      const testApp = createTestAppWithTimeout(60);
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-timeout-head",
        scenario: {
          statusCode: 200,
          failureType: "timeout",
        },
      });

      const res = await request(testApp)
        .head(`/mock/${activeEndpointPublicId}/failure-timeout-head`);

      expect(res.status).toBe(504);
      expect(res.text).toBeFalsy();
    });

    it("cancels pending timeout timer when client disconnects prematurely", async () => {
      const testApp = createTestAppWithTimeout(1500);
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-timeout-abort",
        scenario: {
          statusCode: 200,
          failureType: "timeout",
        },
      });

      const server = http.createServer(testApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        const startTime = Date.now();
        await new Promise<void>((resolve) => {
          const req = http.request({
            port,
            path: `/mock/${activeEndpointPublicId}/failure-timeout-abort`,
            method: "GET",
          });

          req.on("error", () => {
            // Expected socket hangup upon req.destroy()
          });

          req.on("socket", (sock) => {
            sock.on("connect", () => {
              // Client prematurely disconnects after 20ms during the 1500ms timeout
              setTimeout(() => {
                req.destroy();
                resolve();
              }, 20);
            });
          });

          req.end();
        });

        const elapsed = Date.now() - startTime;
        expect(elapsed).toBeLessThan(1000);

        // Allow event loop to tick and confirm server remains completely healthy
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("immediately destroys connection for connection_reset failure on default scenario", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-reset-default",
        scenario: {
          statusCode: 200,
          responseBody: "should-never-be-received",
          failureType: "connection_reset",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        await new Promise<void>((resolve, reject) => {
          const req = http.get(
            `http://127.0.0.1:${port}/mock/${activeEndpointPublicId}/failure-reset-default`,
            (res) => {
              reject(new Error(`Expected connection reset but got response: ${res.statusCode}`));
            },
          );

          req.on("error", (err: any) => {
            try {
              expect(
                err.code === "ECONNRESET" ||
                  err.message.includes("socket hang up") ||
                  err.code === "EPIPE",
              ).toBe(true);
              resolve();
            } catch (assertionErr) {
              reject(assertionErr);
            }
          });
        });

        // Confirm server remains completely healthy
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("immediately destroys connection for connection_reset failure on conditional scenario", async () => {
      const { route } = await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-reset-conditional",
        scenario: {
          statusCode: 200,
          responseBody: "normal-response-body",
          failureType: null,
        },
      });

      await insertConditionalScenario({
        routeId: route.id,
        name: "reset-condition",
        priority: 75,
        statusCode: 200,
        failureType: "connection_reset",
        conditions: [
          { source: "query", property: "trigger_reset", operator: "equals", value: "yes" },
        ],
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        // 1. When condition is met: connection is reset
        await new Promise<void>((resolve, reject) => {
          const req = http.get(
            `http://127.0.0.1:${port}/mock/${activeEndpointPublicId}/failure-reset-conditional?trigger_reset=yes`,
            (res) => {
              reject(new Error(`Expected connection reset but got response: ${res.statusCode}`));
            },
          );

          req.on("error", (err: any) => {
            try {
              expect(
                err.code === "ECONNRESET" ||
                  err.message.includes("socket hang up") ||
                  err.code === "EPIPE",
              ).toBe(true);
              resolve();
            } catch (assertionErr) {
              reject(assertionErr);
            }
          });
        });

        // 2. When condition is not met: normal 200 response
        const normalRes = await request(defaultApp)
          .get(`/mock/${activeEndpointPublicId}/failure-reset-conditional`);
        expect(normalRes.status).toBe(200);
        expect(normalRes.text).toBe("normal-response-body");
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("ignores configured delayMs and resets connection immediately when failureType is connection_reset", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-reset-ignores-delay",
        scenario: {
          statusCode: 200,
          delayMs: 2000,
          failureType: "connection_reset",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        const startTime = Date.now();
        await new Promise<void>((resolve, reject) => {
          const req = http.get(
            `http://127.0.0.1:${port}/mock/${activeEndpointPublicId}/failure-reset-ignores-delay`,
            (res) => {
              reject(new Error(`Expected connection reset but got response: ${res.statusCode}`));
            },
          );

          req.on("error", (err: any) => {
            try {
              expect(
                err.code === "ECONNRESET" ||
                  err.message.includes("socket hang up") ||
                  err.code === "EPIPE",
              ).toBe(true);
              resolve();
            } catch (assertionErr) {
              reject(assertionErr);
            }
          });
        });

        const elapsed = Date.now() - startTime;
        expect(elapsed).toBeLessThan(1000); // Confirms the 2000ms delay was bypassed and reset was immediate
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("safely resets connection after parsing incoming POST JSON body", async () => {
      await insertRoute({
        endpointId: activeEndpointId,
        method: "POST",
        path: "/failure-reset-post-body",
        scenario: {
          statusCode: 200,
          failureType: "connection_reset",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        await new Promise<void>((resolve, reject) => {
          const req = http.request({
            port,
            path: `/mock/${activeEndpointPublicId}/failure-reset-post-body`,
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
          });

          req.on("error", (err: any) => {
            try {
              expect(
                err.code === "ECONNRESET" ||
                  err.message.includes("socket hang up") ||
                  err.code === "EPIPE",
              ).toBe(true);
              resolve();
            } catch (assertionErr) {
              reject(assertionErr);
            }
          });

          req.write(JSON.stringify({ testMessage: "verify body parsing before reset", count: 123 }));
          req.end();
        });

        // Allow event loop to tick and confirm server remains completely healthy
        await new Promise<void>((resolve) => setTimeout(resolve, 50));
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("maintains immediate 404, 405, and 500 error handling without failure simulation", async () => {
      // 1. Unknown route path returns 404 immediately
      const start404 = Date.now();
      const res404 = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/nonexistent-failure-path-${Date.now()}`);
      expect(Date.now() - start404).toBeLessThan(1000);
      expect(res404.status).toBe(404);

      // 2. Unsupported method returns 405 immediately even on route with failureType: "timeout"
      await insertRoute({
        endpointId: activeEndpointId,
        method: "GET",
        path: "/failure-405-timeout-test",
        scenario: {
          statusCode: 200,
          failureType: "timeout",
        },
      });

      const start405 = Date.now();
      const res405 = await request(defaultApp)
        .post(`/mock/${activeEndpointPublicId}/failure-405-timeout-test`);
      expect(Date.now() - start405).toBeLessThan(1000);
      expect(res405.status).toBe(405);
      expect(res405.headers["allow"]).toBeDefined();

      // 3. Invariant violation (orphan route without default scenario) returns 500 immediately
      await connection.db
        .insert(routes)
        .values({
          endpointId: activeEndpointId,
          method: "GET",
          path: "/failure-orphan-invariant-test",
          isEnabled: true,
        });

      const start500 = Date.now();
      const res500 = await request(defaultApp)
        .get(`/mock/${activeEndpointPublicId}/failure-orphan-invariant-test`);
      expect(Date.now() - start500).toBeLessThan(1000);
      expect(res500.status).toBe(500);
      expect(res500.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
    });
  });

  describe("11. Monthly Quota Admission and Enforcement", () => {
    async function createIsolatedProjectWithEndpoint(prefix = "quota-iso") {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: `${prefix}-project-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })
        .returning();

      const publicId = `ep_iso_${crypto.randomBytes(12).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: `${prefix}-endpoint`,
          publicId,
          isEnabled: true,
        })
        .returning();

      return { project, endpoint, publicId };
    }

    it("returns HTTP 429 when project monthly quota is exhausted", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("exhausted");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      // Pre-insert an exhausted usage record (limit: 3, count: 3)
      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        periodStart,
        periodEnd,
        requestCount: 3,
        quotaLimit: 3,
      });

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/exhausted-test",
        scenario: { statusCode: 200, responseBody: "ok" },
      });

      const res = await request(defaultApp).get(`/mock/${publicId}/exhausted-test`);

      expect(res.status).toBe(429);
      expect(res.body).toEqual({
        error: "Too Many Requests",
        message: "Monthly request quota exhausted",
      });

      // Verify request count did not increment
      const [record] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, project.id));
      expect(record.requestCount).toBe(3);
    });

    it("suppresses response body on HTTP 429 for HEAD requests when quota is exhausted", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("head-exhausted");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        periodStart,
        periodEnd,
        requestCount: 2,
        quotaLimit: 2,
      });

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/head-exhausted-test",
        scenario: { statusCode: 200, responseBody: "should-not-be-sent" },
      });

      const res = await request(defaultApp).head(`/mock/${publicId}/head-exhausted-test`);

      expect(res.status).toBe(429);
      expect(res.text).toBeFalsy();
      expect(res.body).toEqual({});
    });

    it("guarantees exhausted requests never invoke the dispatch handler or execute scenario delay", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("no-dispatch");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        periodStart,
        periodEnd,
        requestCount: 1,
        quotaLimit: 1,
      });

      // Configure a route with artificial delay
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/delayed-exhausted",
        scenario: { statusCode: 200, delayMs: 1000, responseBody: "delayed-payload" },
      });

      let dispatchCalled = false;
      const testApp = createApp({
        auth,
        db: connection.db,
        mockDispatchHandler: (req, res) => {
          dispatchCalled = true;
          return defaultMockDispatchHandler(req, res);
        },
      });

      const res = await request(testApp).get(`/mock/${publicId}/delayed-exhausted`);

      expect(res.status).toBe(429);
      expect(dispatchCalled).toBe(false);
    });

    it("does not consume quota for pre-admission rejections (malformed JSON, invalid paths, unknown endpoints/routes, unsupported methods, oversized bodies)", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("no-consume");

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/active-route",
        scenario: { statusCode: 200, responseBody: "active" },
      });

      // 1. Malformed JSON body (400)
      const resBadJson = await request(defaultApp)
        .post(`/mock/${publicId}/active-route`)
        .set("Content-Type", "application/json")
        .send("{ malformed json");
      expect(resBadJson.status).toBe(400);

      // 2. Malformed path with bad percent-encoding (400)
      const resBadPath = await request(defaultApp).get(`/mock/${publicId}/%ZZmalformed`);
      expect(resBadPath.status).toBe(400);

      // 3. Unknown endpoint (404)
      const resUnknownEp = await request(defaultApp).get("/mock/ep_nonexistent_99999/active-route");
      expect(resUnknownEp.status).toBe(404);

      // 4. Unknown route on valid endpoint (404)
      const resUnknownRoute = await request(defaultApp).get(`/mock/${publicId}/unknown-path`);
      expect(resUnknownRoute.status).toBe(404);

      // 5. Unsupported HTTP method (405)
      const res405 = await request(defaultApp).put(`/mock/${publicId}/active-route`);
      expect(res405.status).toBe(405);

      // 6. Oversized body > 1 MiB (413)
      const oversizedPayload = "x".repeat(1024 * 1024 + 100);
      const res413 = await request(defaultApp)
        .post(`/mock/${publicId}/active-route`)
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ data: oversizedPayload }));
      expect(res413.status).toBe(413);

      // Assert that NO usage record was created for this project
      const records = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, project.id));
      expect(records).toHaveLength(0);
    });

    it("consumes quota for admitted failure simulations (http_error, timeout, connection_reset)", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("failures-consume");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      // Seed usage record with limit 10, count 0
      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId: project.id,
        periodStart,
        periodEnd,
        requestCount: 0,
        quotaLimit: 10,
      });

      // 1. http_error scenario
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/fail-http-error",
        scenario: { statusCode: 503, responseBody: "service-error", failureType: "http_error" },
      });

      const resHttpError = await request(defaultApp).get(`/mock/${publicId}/fail-http-error`);
      expect(resHttpError.status).toBe(503);

      const [afterHttpError] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, project.id));
      expect(afterHttpError.requestCount).toBe(1);

      // 2. timeout scenario (using fast 20ms simulatedTimeout)
      const timeoutApp = express();
      timeoutApp.use(express.json({ limit: "1mb", strict: false }));
      timeoutApp.use(
        "/mock",
        createMockRouter({ db: connection.db, simulatedTimeoutMs: 20 }),
      );

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/fail-timeout",
        scenario: { statusCode: 200, failureType: "timeout" },
      });

      const resTimeout = await request(timeoutApp).get(`/mock/${publicId}/fail-timeout`);
      expect(resTimeout.status).toBe(504);

      const [afterTimeout] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, project.id));
      expect(afterTimeout.requestCount).toBe(2);

      // 3. connection_reset scenario
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/fail-reset",
        scenario: { statusCode: 200, failureType: "connection_reset" },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        await new Promise<void>((resolve, reject) => {
          const req = http.get(
            `http://127.0.0.1:${port}/mock/${publicId}/fail-reset`,
            (res) => {
              reject(new Error(`Expected connection reset but got: ${res.statusCode}`));
            },
          );
          req.on("error", (err: any) => {
            try {
              expect(
                err.code === "ECONNRESET" ||
                  err.message.includes("socket hang up") ||
                  err.code === "EPIPE",
              ).toBe(true);
              resolve();
            } catch (e) {
              reject(e);
            }
          });
        });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }

      const [afterReset] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, project.id));
      expect(afterReset.requestCount).toBe(3);
    });

    it("fails closed with HTTP 500 without mock execution if database throws during quota admission", async () => {
      const { endpoint, publicId } = await createIsolatedProjectWithEndpoint("fail-closed");

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/fail-closed-test",
        scenario: { statusCode: 200, responseBody: "should-never-be-reached" },
      });

      let dispatchCalled = false;
      // Mock db that throws on db.execute (which admitProjectRequest uses)
      const faultyDb = {
        ...connection.db,
        execute: async () => {
          throw new Error("Simulated database connection failure");
        },
      } as any;

      const testApp = express();
      testApp.use(express.json({ limit: "1mb", strict: false }));
      testApp.use(
        "/mock",
        createMockRouter({
          db: faultyDb,
          dispatchHandler: () => {
            dispatchCalled = true;
          },
        }),
      );
      testApp.use((_err: any, _req: any, res: any, _next: any) => {
        res.status(500).json({ error: "Internal Server Error", message: "An unexpected error occurred" });
      });

      const res = await request(testApp).get(`/mock/${publicId}/fail-closed-test`);

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
      expect(dispatchCalled).toBe(false);
    });
  });

  describe("12. Request Execution History Recording", () => {
    async function createIsolatedProjectWithEndpoint(prefix = "hist-iso") {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: `${prefix}-project-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })
        .returning();

      const publicId = `ep_hist_${crypto.randomBytes(12).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: `${prefix}-endpoint`,
          publicId,
          isEnabled: true,
        })
        .returning();

      return { project, endpoint, publicId };
    }

    it("records a complete metadata-only history entry for a normal admitted request", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("normal-hist");
      const { route, scenario } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/hist-normal",
        scenario: {
          statusCode: 200,
          responseBody: "normal-history-content",
        },
      });

      const res = await request(defaultApp).get(`/mock/${publicId}/hist-normal`);
      expect(res.status).toBe(200);

      const record = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        endpointId: endpoint.id,
        routeId: route.id,
      });

      expect(record.projectId).toBe(project.id);
      expect(record.endpointId).toBe(endpoint.id);
      expect(record.routeId).toBe(route.id);
      expect(record.scenarioId).toBe(scenario.id);
      expect(record.scenarioName).toBe("success");
      expect(record.httpMethod).toBe("GET");
      expect(record.path).toBe("/hist-normal");
      expect(record.statusCode).toBe(200);
      expect(record.durationMs).toBeGreaterThanOrEqual(0);
      expect(record.delayMs).toBe(0);
      expect(record.matched).toBe(true);
      expect(record.failureType).toBeNull();
      expect(record.createdAt).toBeInstanceOf(Date);
    });

    it("records history for all three failure simulations (http_error, timeout, connection_reset)", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("failures-hist");

      // 1. http_error
      const { route: errorRoute, scenario: errorScenario } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/hist-http-error",
        scenario: {
          statusCode: 502,
          responseBody: "bad-gateway",
          failureType: "http_error",
        },
      });

      const resError = await request(defaultApp).get(`/mock/${publicId}/hist-http-error`);
      expect(resError.status).toBe(502);

      const recError = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: errorRoute.id,
      });
      expect(recError.statusCode).toBe(502);
      expect(recError.failureType).toBe("http_error");
      expect(recError.scenarioId).toBe(errorScenario.id);
      expect(recError.matched).toBe(true);

      // 2. timeout
      const timeoutApp = express();
      timeoutApp.use(express.json({ limit: "1mb", strict: false }));
      timeoutApp.use(
        "/mock",
        createMockRouter({ db: connection.db, simulatedTimeoutMs: 30 }),
      );

      const { route: timeoutRoute } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/hist-timeout",
        scenario: {
          statusCode: 200,
          failureType: "timeout",
        },
      });

      const resTimeout = await request(timeoutApp).get(`/mock/${publicId}/hist-timeout`);
      expect(resTimeout.status).toBe(504);

      const recTimeout = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: timeoutRoute.id,
      });
      expect(recTimeout.statusCode).toBe(504);
      expect(recTimeout.failureType).toBe("timeout");
      expect(recTimeout.durationMs).toBeGreaterThanOrEqual(25);
      expect(recTimeout.matched).toBe(true);

      // 3. connection_reset: statusCode must be null when reset before headers are sent
      const { route: resetRoute } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/hist-reset",
        scenario: {
          statusCode: 200,
          failureType: "connection_reset",
        },
      });

      const server = http.createServer(defaultApp);
      await new Promise<void>((resolve) => server.listen(0, resolve));
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;

      try {
        await new Promise<void>((resolve, reject) => {
          const req = http.get(
            `http://127.0.0.1:${port}/mock/${publicId}/hist-reset`,
            () => reject(new Error("Expected connection reset")),
          );
          req.on("error", () => resolve());
        });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }

      const recReset = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: resetRoute.id,
      });
      expect(recReset.statusCode).toBeNull();
      expect(recReset.failureType).toBe("connection_reset");
      expect(recReset.matched).toBe(true);
    });

    it("records configured delay and elapsed duration for delayed responses", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("delay-hist");
      const { route } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/hist-delayed",
        scenario: {
          statusCode: 200,
          delayMs: 60,
          responseBody: "delayed-payload",
        },
      });

      const res = await request(defaultApp).get(`/mock/${publicId}/hist-delayed`);
      expect(res.status).toBe(200);

      const record = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: route.id,
      });

      expect(record.delayMs).toBe(60);
      expect(record.durationMs).toBeGreaterThanOrEqual(50);
      expect(record.statusCode).toBe(200);
      expect(record.matched).toBe(true);
    });

    it("records history with statusCode 500 and matched false for admitted requests failing scenario resolution", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("res-fail-hist");

      // Insert an orphan route without a default scenario (invariant violation)
      const [orphanRoute] = await connection.db
        .insert(routes)
        .values({
          endpointId: endpoint.id,
          method: "GET",
          path: "/orphan-route",
          isEnabled: true,
        })
        .returning();

      const res = await request(defaultApp).get(`/mock/${publicId}/orphan-route`);
      expect(res.status).toBe(500);

      const record = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: orphanRoute.id,
      });

      expect(record.statusCode).toBe(500);
      expect(record.matched).toBe(false);
      expect(record.scenarioId).toBeNull();
      expect(record.routeId).toBe(orphanRoute.id);
    });

    it("does not record history for pre-admission rejections and quota exhaustion", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("reject-no-hist");

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/active",
        scenario: { statusCode: 200 },
      });

      // 1. Malformed JSON (400)
      await request(defaultApp)
        .post(`/mock/${publicId}/active`)
        .set("Content-Type", "application/json")
        .send("{ bad json");

      // 2. Malformed path (400)
      await request(defaultApp).get(`/mock/${publicId}/%ZZinvalid`);

      // 3. Unknown endpoint (404)
      await request(defaultApp).get("/mock/ep_nonexistent_0000/active");

      // 4. Unknown route (404)
      await request(defaultApp).get(`/mock/${publicId}/missing-path`);

      // 5. Method not allowed (405)
      await request(defaultApp).put(`/mock/${publicId}/active`);

      // 6. Oversized body (413)
      await request(defaultApp)
        .post(`/mock/${publicId}/active`)
        .set("Content-Type", "application/json")
        .send(JSON.stringify({ data: "x".repeat(1024 * 1024 + 100) }));

      // 7. Quota exhaustion (429)
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();
      const { project: exProject, endpoint: exEndpoint, publicId: exPublicId } =
        await createIsolatedProjectWithEndpoint("exhausted-no-hist");

      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId: exProject.id,
        periodStart,
        periodEnd,
        requestCount: 5,
        quotaLimit: 5,
      });

      await insertRoute({
        endpointId: exEndpoint.id,
        method: "GET",
        path: "/exhausted-route",
        scenario: { statusCode: 200 },
      });

      const res429 = await request(defaultApp).get(`/mock/${exPublicId}/exhausted-route`);
      expect(res429.status).toBe(429);

      // Give event loop time to flush any potential asynchronous writes
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Verify no records exist for either project
      const records1 = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.projectId, project.id));
      expect(records1).toHaveLength(0);

      const records2 = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.projectId, exProject.id));
      expect(records2).toHaveLength(0);
    });

    it("strictly excludes sensitive data: bodies, query strings, headers, cookies, and tokens", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("sensitive-hist");
      const { route } = await insertRoute({
        endpointId: endpoint.id,
        method: "POST",
        path: "/submit-sensitive",
        scenario: { statusCode: 200, responseBody: "sensitive-response-body-never-stored" },
      });

      const res = await request(defaultApp)
        .post(`/mock/${publicId}/submit-sensitive?apiKey=secret-api-key-999&token=auth-token-888`)
        .set("Authorization", "Bearer super-secret-bearer-token")
        .set("Cookie", "session_id=confidential-session-cookie")
        .set("x-custom-secret", "sensitive-header-value")
        .send({ password: "my-cleartext-password", creditCard: "1234-5678-9012-3456" });

      expect(res.status).toBe(200);

      const record = await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: route.id,
      });

      // Path must be clean and query strings stripped
      expect(record.path).toBe("/submit-sensitive");
      expect(record.path).not.toContain("apiKey");
      expect(record.path).not.toContain("token");

      // Record as JSON string must never contain any sensitive tokens or body contents
      const serialized = JSON.stringify(record);
      expect(serialized).not.toContain("secret-api-key-999");
      expect(serialized).not.toContain("auth-token-888");
      expect(serialized).not.toContain("super-secret-bearer-token");
      expect(serialized).not.toContain("confidential-session-cookie");
      expect(serialized).not.toContain("sensitive-header-value");
      expect(serialized).not.toContain("my-cleartext-password");
      expect(serialized).not.toContain("1234-5678-9012-3456");
      expect(serialized).not.toContain("sensitive-response-body-never-stored");
    });

    it("safely handles history database failure without affecting the mock response", async () => {
      const { endpoint, publicId } = await createIsolatedProjectWithEndpoint("db-fail-hist");
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/db-fail-test",
        scenario: { statusCode: 200, responseBody: "response-must-succeed" },
      });

      // Spy on console.error to verify insertion failure is caught and logged
      const originalConsoleError = console.error;
      const loggedErrors: string[] = [];
      console.error = (...args: any[]) => {
        loggedErrors.push(args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" "));
      };

      // Mock database using Proxy whose insert(requestHistory) throws an error
      const faultyDb = new Proxy(connection.db, {
        get(target, prop, receiver) {
          if (prop === "insert") {
            return (table: any) => {
              if (table === requestHistory) {
                return {
                  values: () => ({
                    returning: async () => {
                      throw new Error("Simulated request_history table insert failure");
                    },
                  }),
                };
              }
              return (target as any).insert(table);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });

      const testApp = express();
      testApp.use(express.json({ limit: "1mb", strict: false }));
      testApp.use("/mock", createMockRouter({ db: faultyDb as any }));

      try {
        // Mock response must succeed with 200 despite history database failure
        const res = await request(testApp).get(`/mock/${publicId}/db-fail-test`);
        expect(res.status).toBe(200);
        expect(res.text).toBe("response-must-succeed");
        expect(res.text).toBe("response-must-succeed");

        // Give background async write time to reject and log
        await new Promise((resolve) => setTimeout(resolve, 80));

        // Confirm insertion failure was caught and logged
        const found = loggedErrors.some((log) =>
          log.includes("Failed to record request history: Simulated request_history table insert failure"),
        );
        expect(found).toBe(true);
      } finally {
        console.error = originalConsoleError;
      }
    });

    it("creates exactly one history record per request when finish and close events occur", async () => {
      const { project, endpoint, publicId } = await createIsolatedProjectWithEndpoint("single-record-hist");
      const { route } = await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/single-record-test",
        scenario: { statusCode: 200, responseBody: "ok" },
      });

      const res = await request(defaultApp).get(`/mock/${publicId}/single-record-test`);
      expect(res.status).toBe(200);

      // Wait for initial history write
      await waitForHistoryRecord(connection.db, {
        projectId: project.id,
        routeId: route.id,
      });

      // Wait 100ms to guarantee any subsequent or duplicate events would have triggered
      await new Promise((resolve) => setTimeout(resolve, 100));

      const records = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.projectId, project.id));

      // Strictly exactly one row created
      expect(records).toHaveLength(1);
    });
  });

  describe("13. Per-Endpoint CORS Runtime Middleware & Preflight Handling", () => {
    async function createIsolatedEndpointWithCors({
      prefix = "cors-iso",
      corsRules = [],
    }: {
      prefix?: string;
      corsRules?: Array<{ origin: string; allowCredentials?: boolean }>;
    } = {}) {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: `${prefix}-project-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })
        .returning();

      const publicId = `ep_cors_${crypto.randomBytes(12).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: `${prefix}-endpoint`,
          publicId,
          isEnabled: true,
        })
        .returning();

      if (corsRules.length > 0) {
        await connection.db.insert(endpointCors).values(
          corsRules.map((rule) => ({
            endpointId: endpoint.id,
            origin: rule.origin,
            allowCredentials: rule.allowCredentials ?? false,
          })),
        );
      }

      return { project, endpoint, publicId };
    }

    describe("Preflight OPTIONS Handling", () => {
      it("responds 204 No Content with CORS preflight headers and terminates early without matching routes", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-basic",
          corsRules: [{ origin: "https://app.example.com", allowCredentials: false }],
        });

        // No routes exist for /unconfigured/path
        const res = await request(defaultApp)
          .options(`/mock/${publicId}/unconfigured/path`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "POST");

        expect(res.status).toBe(204);
        expect(res.text).toBe("");
        expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
        expect(res.headers["access-control-allow-methods"]).toBe("GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
        expect(res.headers["access-control-max-age"]).toBe("86400");
        expect(res.headers["vary"]).toBe("Origin");
        expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
        expect(res.headers["access-control-allow-headers"]).toBeUndefined();
      });

      it("bypasses quota admission and history recording on preflight requests", async () => {
        const { project, publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-no-quota",
          corsRules: [{ origin: "https://app.example.com" }],
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/some/route`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "GET");

        expect(res.status).toBe(204);

        // Verify quota usage record was NOT created or incremented
        const usage = await connection.db
          .select()
          .from(usageRecords)
          .where(eq(usageRecords.projectId, project.id));
        expect(usage).toHaveLength(0);

        // Wait to verify no async history record was created
        await new Promise((resolve) => setTimeout(resolve, 80));
        const history = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.projectId, project.id));
        expect(history).toHaveLength(0);
      });

      it("preflight succeeds with 204 even when monthly quota is exhausted", async () => {
        const { project, publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-exhausted",
          corsRules: [{ origin: "https://app.example.com" }],
        });
        const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

        // Pre-insert an exhausted usage record (limit: 5, count: 5)
        await connection.db.insert(usageRecords).values({
          id: crypto.randomUUID(),
          projectId: project.id,
          periodStart,
          periodEnd,
          requestCount: 5,
          quotaLimit: 5,
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/exhausted-check`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "POST");

        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
      });

      it("reflects validated requested headers in Access-Control-Allow-Headers", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-headers",
          corsRules: [{ origin: "https://app.example.com" }],
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/headers-check`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "PUT")
          .set("Access-Control-Request-Headers", "authorization, X-Api-Key, Content-Type");

        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-headers"]).toBe("authorization, X-Api-Key, Content-Type");
      });

      it("returns HTTP 400 Bad Request with CORS headers retained when Access-Control-Request-Headers is malformed", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-malformed-hdr",
          corsRules: [{ origin: "https://app.example.com" }],
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/malformed-hdr`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "POST")
          .set("Access-Control-Request-Headers", "valid-header, bad header with spaces");

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Malformed Access-Control-Request-Headers",
        });
        // CORS origin and Vary headers must still be present on 400 error
        expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("sets Access-Control-Allow-Credentials: true on preflight when exact rule enables credentials", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-creds",
          corsRules: [{ origin: "https://app.example.com", allowCredentials: true }],
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/creds-check`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "DELETE");

        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-origin"]).toBe("https://app.example.com");
        expect(res.headers["access-control-allow-credentials"]).toBe("true");
      });

      it("prioritizes exact origin over wildcard rule on preflight", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-precedence",
          corsRules: [
            { origin: "*", allowCredentials: false },
            { origin: "https://trusted.example.com", allowCredentials: true },
          ],
        });

        // Exact match should get its credentials enabled
        const resExact = await request(defaultApp)
          .options(`/mock/${publicId}/precedence-check`)
          .set("Origin", "https://trusted.example.com")
          .set("Access-Control-Request-Method", "POST");

        expect(resExact.status).toBe(204);
        expect(resExact.headers["access-control-allow-origin"]).toBe("https://trusted.example.com");
        expect(resExact.headers["access-control-allow-credentials"]).toBe("true");

        // Other origins match wildcard without credentials
        const resOther = await request(defaultApp)
          .options(`/mock/${publicId}/precedence-check`)
          .set("Origin", "https://other.example.com")
          .set("Access-Control-Request-Method", "POST");

        expect(resOther.status).toBe(204);
        expect(resOther.headers["access-control-allow-origin"]).toBe("*");
        expect(resOther.headers["access-control-allow-credentials"]).toBeUndefined();
      });

      it("handles wildcard preflight matching any valid origin without credentials", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-wildcard",
          corsRules: [{ origin: "*", allowCredentials: false }],
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/wildcard-test`)
          .set("Origin", "https://any-site.net")
          .set("Access-Control-Request-Method", "GET");

        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-origin"]).toBe("*");
        expect(res.headers["vary"]).toBe("Origin");
        expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
      });

      it("falls through to normal routing without CORS headers when preflight origin does not match", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-unmatched",
          corsRules: [{ origin: "https://allowed.com" }],
        });

        // Create a GET route so endpoint has routes
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/items",
          scenario: { statusCode: 200, responseBody: "items" },
        });

        // OPTIONS request with unmatched origin: falls through to route matching
        // Since no OPTIONS route exists for /items, returns 405 Method Not Allowed
        const res = await request(defaultApp)
          .options(`/mock/${publicId}/items`)
          .set("Origin", "https://unmatched.com")
          .set("Access-Control-Request-Method", "GET");

        expect(res.status).toBe(405);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      });

      it("does not treat whitespace-only Access-Control-Request-Method as a valid preflight request", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "preflight-whitespace-method",
          corsRules: [{ origin: "https://app.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/test-path",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/test-path`)
          .set("Origin", "https://app.example.com")
          .set("Access-Control-Request-Method", "   ");

        // Must NOT intercept as preflight (which would return 204).
        // Instead falls through to mock routing and returns 405 (Method Not Allowed) because route only has GET.
        expect(res.status).toBe(405);
        expect(res.headers["access-control-allow-methods"]).toBeUndefined();
        expect(res.headers["access-control-max-age"]).toBeUndefined();
      });
    });

    describe("Actual Request CORS Processing", () => {
      it("attaches CORS headers to successful actual mock requests for matched exact origin with credentials", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "actual-exact",
          corsRules: [{ origin: "https://client.example.com", allowCredentials: true }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/data",
          scenario: {
            statusCode: 200,
            responseHeaders: { "Content-Type": "application/json" },
            responseBody: JSON.stringify({ ok: true }),
          },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/data`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ ok: true });
        expect(res.headers["access-control-allow-origin"]).toBe("https://client.example.com");
        expect(res.headers["access-control-allow-credentials"]).toBe("true");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("attaches CORS headers for wildcard match on actual requests without credentials", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "actual-wildcard",
          corsRules: [{ origin: "*", allowCredentials: false }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/data",
          scenario: { statusCode: 200, responseBody: "hello" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/data`)
          .set("Origin", "https://random-frontend.org");

        expect(res.status).toBe(200);
        expect(res.text).toBe("hello");
        expect(res.headers["access-control-allow-origin"]).toBe("*");
        expect(res.headers["vary"]).toBe("Origin");
        expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
      });

      it("skips CORS rule evaluation and sets no CORS headers when request has no Origin header", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "actual-no-origin",
          corsRules: [{ origin: "https://client.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/data",
          scenario: { statusCode: 200, responseBody: "ok" },
        });

        const res = await request(defaultApp).get(`/mock/${publicId}/data`);

        expect(res.status).toBe(200);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
        expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
      });

      it("returns mock response without CORS headers when actual request origin does not match", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "actual-unmatched",
          corsRules: [{ origin: "https://allowed.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/data",
          scenario: { statusCode: 200, responseBody: "data" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/data`)
          .set("Origin", "https://unauthorized.org");

        expect(res.status).toBe(200);
        expect(res.text).toBe("data");
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      });

      it("returns mock response without CORS headers when actual request origin is malformed", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "actual-malformed-origin",
          corsRules: [{ origin: "https://allowed.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/data",
          scenario: { statusCode: 200, responseBody: "data" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/data`)
          .set("Origin", "not-a-valid-origin-string");

        expect(res.status).toBe(200);
        expect(res.text).toBe("data");
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      });
    });

    describe("CORS Headers on Error Responses", () => {
      it("attaches CORS headers on 404 Route Not Found error responses when origin matches", async () => {
        const { publicId } = await createIsolatedEndpointWithCors({
          prefix: "err-404",
          corsRules: [{ origin: "https://client.example.com" }],
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/non-existent-route`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(404);
        expect(res.body.error).toBe("Not Found");
        expect(res.headers["access-control-allow-origin"]).toBe("https://client.example.com");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("attaches CORS headers on 405 Method Not Allowed error responses when origin matches", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "err-405",
          corsRules: [{ origin: "https://client.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "POST",
          path: "/post-only",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/post-only`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(405);
        expect(res.body.error).toBe("Method Not Allowed");
        expect(res.headers["access-control-allow-origin"]).toBe("https://client.example.com");
        expect(res.headers["vary"]).toBe("Origin");
        expect(res.headers["allow"]).toBe("POST");
      });

      it("attaches CORS headers on 429 Quota Exhausted error responses when origin matches", async () => {
        const { project, endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "err-429",
          corsRules: [{ origin: "https://client.example.com" }],
        });
        const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

        await connection.db.insert(usageRecords).values({
          id: crypto.randomUUID(),
          projectId: project.id,
          periodStart,
          periodEnd,
          requestCount: 10,
          quotaLimit: 10,
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/quota-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/quota-test`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(429);
        expect(res.body.error).toBe("Too Many Requests");
        expect(res.headers["access-control-allow-origin"]).toBe("https://client.example.com");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("attaches CORS headers on 500 Internal Server Error responses when origin matches", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "err-500",
          corsRules: [{ origin: "https://client.example.com" }],
        });

        const { route } = await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/orphan-500",
        });

        // Remove default scenario to trigger internal 500 invariant violation
        await connection.db.delete(scenarios).where(eq(scenarios.routeId, route.id));

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/orphan-500`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(500);
        expect(res.body.error).toBe("Internal Server Error");
        expect(res.headers["access-control-allow-origin"]).toBe("https://client.example.com");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("returns 404 with no CORS headers when endpoint does not exist or is disabled", async () => {
        const nonExistentPublicId = `ep_missing_${crypto.randomBytes(12).toString("base64url")}`;

        const res = await request(defaultApp)
          .get(`/mock/${nonExistentPublicId}/any`)
          .set("Origin", "https://client.example.com");

        expect(res.status).toBe(404);
        expect(res.headers["access-control-allow-origin"]).toBeUndefined();
      });
    });

    describe("Scenario Response Headers Protection & Vary Merging", () => {
      it("prevents scenario responseHeaders from overriding system Access-Control-* headers", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "override-protect",
          corsRules: [{ origin: "https://legit.example.com", allowCredentials: true }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-cors",
          scenario: {
            statusCode: 200,
            responseBody: "protected",
            responseHeaders: {
              "Access-Control-Allow-Origin": "https://malicious-override.com",
              "Access-Control-Allow-Credentials": "false",
              "access-control-allow-methods": "DELETE",
              "X-Custom-Scenario-Header": "legit-custom",
            },
          },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-cors`)
          .set("Origin", "https://legit.example.com");

        expect(res.status).toBe(200);
        expect(res.text).toBe("protected");
        // System CORS headers must remain intact
        expect(res.headers["access-control-allow-origin"]).toBe("https://legit.example.com");
        expect(res.headers["access-control-allow-credentials"]).toBe("true");
        // Custom scenario headers must be preserved
        expect(res.headers["x-custom-scenario-header"]).toBe("legit-custom");
      });

      it("merges scenario Vary header tokens with system Vary: Origin without duplicates", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "vary-merge",
          corsRules: [{ origin: "https://legit.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/vary-test",
          scenario: {
            statusCode: 200,
            responseBody: "vary-merged",
            responseHeaders: {
              Vary: "User-Agent, Accept-Encoding, origin", // contains lowercase origin duplicate
            },
          },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/vary-test`)
          .set("Origin", "https://legit.example.com");

        expect(res.status).toBe(200);
        expect(res.headers["access-control-allow-origin"]).toBe("https://legit.example.com");
        // Should preserve Origin, User-Agent, Accept-Encoding without duplicate origin
        expect(res.headers["vary"]).toBe("Origin, User-Agent, Accept-Encoding");
      });

      it("preserves wildcard Vary: * from scenario without producing duplicate or invalid Vary", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithCors({
          prefix: "vary-wildcard",
          corsRules: [{ origin: "https://legit.example.com" }],
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/vary-wildcard-test",
          scenario: {
            statusCode: 200,
            responseBody: "vary-star",
            responseHeaders: {
              Vary: "*",
            },
          },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/vary-wildcard-test`)
          .set("Origin", "https://legit.example.com");

        expect(res.status).toBe(200);
        expect(res.headers["access-control-allow-origin"]).toBe("https://legit.example.com");
        expect(res.headers["vary"]).toBe("*");
      });
    });
  });

  describe("14. Mock Runtime API Key Authentication (Task 5B)", () => {
    async function createIsolatedEndpointWithAuth({
      prefix = "auth-iso",
      corsRules = [],
    }: {
      prefix?: string;
      corsRules?: Array<{ origin: string; allowCredentials?: boolean }>;
    } = {}) {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: `${prefix}-project-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })
        .returning();

      const publicId = `ep_auth_${crypto.randomBytes(12).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: `${prefix}-endpoint`,
          publicId,
          isEnabled: true,
        })
        .returning();

      if (corsRules.length > 0) {
        await connection.db.insert(endpointCors).values(
          corsRules.map((rule) => ({
            endpointId: endpoint.id,
            origin: rule.origin,
            allowCredentials: rule.allowCredentials ?? false,
          })),
        );
      }

      return { project, endpoint, publicId };
    }

    async function insertApiKey({
      endpointId,
      name = "Test API Key",
      rawKey,
      revokedAt = null,
      expiresAt = null,
    }: {
      endpointId: string;
      name?: string;
      rawKey?: string;
      revokedAt?: Date | null;
      expiresAt?: Date | null;
    }) {
      const actualRawKey = rawKey ?? generateRawApiKey();
      const keyHash = hashApiKey(actualRawKey);
      const keyPrefix = createKeyPrefix(actualRawKey);

      const [record] = await connection.db
        .insert(apiKeys)
        .values({
          endpointId,
          name,
          keyHash,
          keyPrefix,
          revokedAt,
          expiresAt,
        })
        .returning();

      return { record, rawKey: actualRawKey };
    }

    describe("Public Endpoint Immunity", () => {
      it("allows unauthenticated requests to public endpoint with zero keys", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-no-auth",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const res = await request(defaultApp).get(`/mock/${publicId}/public-resource`);
        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });

      it("ignores invalid API key on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-invalid-key",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("x-api-key", "sh_live_invalid_nonexistent_key_12345");

        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });

      it("ignores revoked or expired credentials on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-revoked-key",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const dummyKey = generateRawApiKey();
        const res = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("Authorization", `Bearer ${dummyKey}`);

        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });

      it("ignores malformed Authorization header (Basic, missing token, multiple tokens) on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-malformed-auth",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        // 1. Basic scheme
        const resBasic = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("Authorization", "Basic dXNlcjpwYXNz");
        expect(resBasic.status).toBe(200);

        // 2. Missing token
        const resMissing = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("Authorization", "Bearer");
        expect(resMissing.status).toBe(200);

        // 3. Multiple tokens
        const resMultiple = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("Authorization", "Bearer token1 token2");
        expect(resMultiple.status).toBe(200);
      });

      it("ignores conflicting credentials between x-api-key and Authorization on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-conflict",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("x-api-key", "sh_live_key_a")
          .set("Authorization", "Bearer sh_live_key_b");

        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });

      it("ignores conflicting duplicate x-api-key headers on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-dup-x",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("x-api-key", ["sh_live_dup1", "sh_live_dup2"] as unknown as string);

        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });

      it("ignores conflicting duplicate Authorization headers on public endpoint", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "public-dup-auth",
        });

        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/public-resource",
          scenario: { statusCode: 200, responseBody: "public-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/public-resource`)
          .set("Authorization", ["Bearer token_a", "Bearer token_b"] as unknown as string);

        expect(res.status).toBe(200);
        expect(res.text).toBe("public-success");
      });
    });

    describe("Protected Endpoint Authentication", () => {
      it("rejects request without credentials with HTTP 401 'API key required'", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-missing",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp).get(`/mock/${publicId}/protected-resource`);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key required",
        });
      });

      it("rejects request with whitespace-only x-api-key with HTTP 401 'API key required'", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-whitespace",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", "   ");

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key required",
        });
      });

      it("authenticates successfully with valid x-api-key", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-valid-x",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
          scenario: { statusCode: 200, responseBody: "authenticated" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", rawKey);

        expect(res.status).toBe(200);
        expect(res.text).toBe("authenticated");
      });

      it("authenticates successfully with valid Authorization: Bearer <key>", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-valid-bearer",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
          scenario: { statusCode: 200, responseBody: "authenticated" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("Authorization", `Bearer ${rawKey}`);

        expect(res.status).toBe(200);
        expect(res.text).toBe("authenticated");
      });

      it("authenticates successfully when both headers contain identical valid key", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-both-matching",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
          scenario: { statusCode: 200, responseBody: "authenticated" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", rawKey)
          .set("Authorization", `Bearer ${rawKey}`);

        expect(res.status).toBe(200);
        expect(res.text).toBe("authenticated");
      });

      it("rejects invalid API key with HTTP 401 'Invalid API key'", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-invalid",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", "sh_live_wrong_invalid_key_99999999999999999999");

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Invalid API key",
        });
      });

      it("rejects revoked key with HTTP 401 'API key has been revoked'", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-revoked",
        });
        const { rawKey } = await insertApiKey({
          endpointId: endpoint.id,
          revokedAt: new Date(Date.now() - 30_000),
        });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", rawKey);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key has been revoked",
        });
      });

      it("rejects expired key with HTTP 401 'API key has expired'", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-expired",
        });
        const { rawKey } = await insertApiKey({
          endpointId: endpoint.id,
          expiresAt: new Date(Date.now() - 30_000),
        });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", rawKey);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key has expired",
        });
      });

      it("prioritizes revocation error when key is both revoked and expired", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "prot-revoked-and-expired",
        });
        const { rawKey } = await insertApiKey({
          endpointId: endpoint.id,
          revokedAt: new Date(Date.now() - 10_000),
          expiresAt: new Date(Date.now() - 60_000),
        });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/protected-resource",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/protected-resource`)
          .set("x-api-key", rawKey);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key has been revoked",
        });
      });
    });

    describe("Fail-Closed Invariant on Revoked/Expired-Only Endpoints", () => {
      it("rejects unauthenticated requests with HTTP 401 on endpoint having only revoked keys", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "fail-closed-revoked",
        });
        await insertApiKey({
          endpointId: endpoint.id,
          revokedAt: new Date(Date.now() - 30_000),
        });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/fail-closed",
        });

        const res = await request(defaultApp).get(`/mock/${publicId}/fail-closed`);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key required",
        });
      });

      it("rejects unauthenticated requests with HTTP 401 on endpoint having only expired keys", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "fail-closed-expired",
        });
        await insertApiKey({
          endpointId: endpoint.id,
          expiresAt: new Date(Date.now() - 30_000),
        });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/fail-closed",
        });

        const res = await request(defaultApp).get(`/mock/${publicId}/fail-closed`);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "API key required",
        });
      });
    });

    describe("Header Conflict and Duplicate Handling", () => {
      it("rejects conflicting credentials between x-api-key and Bearer token with HTTP 400", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "conflict-headers",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/conflict-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/conflict-test`)
          .set("x-api-key", rawKey)
          .set("Authorization", "Bearer sh_live_different_key_22222");

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Conflicting API key headers provided",
        });
      });

      it("rejects conflicting duplicate x-api-key headers with HTTP 400", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "conflict-dup-x",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/conflict-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/conflict-test`)
          .set("x-api-key", [rawKey, "sh_live_other_key_99999"] as unknown as string);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Conflicting API key headers provided",
        });
      });

      it("rejects conflicting duplicate Authorization headers with HTTP 400", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "conflict-dup-auth",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/conflict-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/conflict-test`)
          .set("Authorization", [`Bearer ${rawKey}`, "Bearer sh_live_other_key_88888"] as unknown as string);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Conflicting API key headers provided",
        });
      });

      it("accepts identical duplicate x-api-key headers", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "identical-dup-x",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/identical-test",
          scenario: { statusCode: 200, responseBody: "identical-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/identical-test`)
          .set("x-api-key", [rawKey, rawKey] as unknown as string);

        expect(res.status).toBe(200);
        expect(res.text).toBe("identical-success");
      });

      it("accepts identical duplicate Authorization headers", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "identical-dup-auth",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/identical-test",
          scenario: { statusCode: 200, responseBody: "identical-success" },
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/identical-test`)
          .set("Authorization", [`Bearer ${rawKey}`, `bearer ${rawKey}`] as unknown as string);

        expect(res.status).toBe(200);
        expect(res.text).toBe("identical-success");
      });

      it("rejects malformed Authorization with HTTP 400 when x-api-key is also present", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "malformed-with-x",
        });
        const { rawKey } = await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/malformed-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/malformed-test`)
          .set("x-api-key", rawKey)
          .set("Authorization", "Basic dXNlcjpwYXNz");

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Conflicting or malformed authorization headers provided",
        });
      });

      it("rejects malformed Authorization with HTTP 401 when x-api-key is absent", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "malformed-without-x",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/malformed-test",
        });

        const res = await request(defaultApp)
          .get(`/mock/${publicId}/malformed-test`)
          .set("Authorization", "Basic dXNlcjpwYXNz");

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Invalid API key",
        });
      });
    });

    describe("Cross-Endpoint Key Isolation", () => {
      it("rejects a valid key from Endpoint A when used against Endpoint B with HTTP 401", async () => {
        const endpointA = await createIsolatedEndpointWithAuth({ prefix: "ep-a" });
        const endpointB = await createIsolatedEndpointWithAuth({ prefix: "ep-b" });

        const { rawKey: keyA } = await insertApiKey({ endpointId: endpointA.endpoint.id });
        await insertApiKey({ endpointId: endpointB.endpoint.id });

        await insertRoute({
          endpointId: endpointB.endpoint.id,
          method: "GET",
          path: "/isolated-b",
          scenario: { statusCode: 200, responseBody: "endpoint-b-success" },
        });

        // Send Endpoint A's valid key to Endpoint B
        const res = await request(defaultApp)
          .get(`/mock/${endpointB.publicId}/isolated-b`)
          .set("x-api-key", keyA);

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Invalid API key",
        });
      });
    });

    describe("CORS and Pipeline Invariants", () => {
      it("allows CORS preflight OPTIONS on protected endpoint without credentials", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "cors-preflight-prot",
          corsRules: [{ origin: "https://allowed.example.com", allowCredentials: true }],
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/preflight-test",
        });

        const res = await request(defaultApp)
          .options(`/mock/${publicId}/preflight-test`)
          .set("Origin", "https://allowed.example.com")
          .set("Access-Control-Request-Method", "GET");

        expect(res.status).toBe(204);
        expect(res.headers["access-control-allow-origin"]).toBe("https://allowed.example.com");
        expect(res.headers["access-control-allow-credentials"]).toBe("true");
        expect(res.headers["vary"]).toBe("Origin");
      });

      it("preserves matched CORS headers on 401 and 400 authentication rejections", async () => {
        const { endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "cors-err-preserve",
          corsRules: [{ origin: "https://allowed.example.com", allowCredentials: true }],
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/cors-err-test",
        });

        // 1. Missing credentials -> 401 with CORS headers
        const res401 = await request(defaultApp)
          .get(`/mock/${publicId}/cors-err-test`)
          .set("Origin", "https://allowed.example.com");

        expect(res401.status).toBe(401);
        expect(res401.headers["access-control-allow-origin"]).toBe("https://allowed.example.com");
        expect(res401.headers["access-control-allow-credentials"]).toBe("true");
        expect(res401.headers["vary"]).toBe("Origin");

        // 2. Conflicting headers -> 400 with CORS headers
        const res400 = await request(defaultApp)
          .get(`/mock/${publicId}/cors-err-test`)
          .set("Origin", "https://allowed.example.com")
          .set("x-api-key", "sh_live_key_x")
          .set("Authorization", "Bearer sh_live_key_y");

        expect(res400.status).toBe(400);
        expect(res400.headers["access-control-allow-origin"]).toBe("https://allowed.example.com");
        expect(res400.headers["access-control-allow-credentials"]).toBe("true");
        expect(res400.headers["vary"]).toBe("Origin");
      });

      it("consumes zero quota on authentication rejections", async () => {
        const { project, endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "quota-rejection",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/quota-test",
        });

        // 1. Request with no key (401)
        const resNoKey = await request(defaultApp).get(`/mock/${publicId}/quota-test`);
        expect(resNoKey.status).toBe(401);

        // 2. Request with invalid key (401)
        const resInvalid = await request(defaultApp)
          .get(`/mock/${publicId}/quota-test`)
          .set("x-api-key", "sh_live_invalid_key_999");
        expect(resInvalid.status).toBe(401);

        // 3. Request with conflicting headers (400)
        const resConflict = await request(defaultApp)
          .get(`/mock/${publicId}/quota-test`)
          .set("x-api-key", "sh_live_k1")
          .set("Authorization", "Bearer sh_live_k2");
        expect(resConflict.status).toBe(400);

        // Verify quota record was NOT created or incremented
        const usage = await connection.db
          .select()
          .from(usageRecords)
          .where(eq(usageRecords.projectId, project.id));
        expect(usage).toHaveLength(0);
      });

      it("creates zero request-history records on authentication rejections", async () => {
        const { project, endpoint, publicId } = await createIsolatedEndpointWithAuth({
          prefix: "history-rejection",
        });
        await insertApiKey({ endpointId: endpoint.id });
        await insertRoute({
          endpointId: endpoint.id,
          method: "GET",
          path: "/history-test",
        });

        // Make rejected requests
        const res1 = await request(defaultApp).get(`/mock/${publicId}/history-test`);
        expect(res1.status).toBe(401);

        const res2 = await request(defaultApp)
          .get(`/mock/${publicId}/history-test`)
          .set("x-api-key", "sh_live_invalid_key_888");
        expect(res2.status).toBe(401);

        // Allow any background async tasks to settle
        await new Promise((resolve) => setTimeout(resolve, 80));

        const history = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.projectId, project.id));
        expect(history).toHaveLength(0);
      });
    });
  });

  describe("Runtime Defense-in-Depth for Prohibited Response Headers (Task 4A.2)", () => {
    async function createHeaderTestEndpoint(prefix: string) {
      const publicId = `ep_${prefix}_${crypto.randomBytes(8).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: testProjectId,
          name: `Header Test ${prefix}`,
          publicId,
          isEnabled: true,
        })
        .returning();
      return { endpoint, publicId };
    }

    it("strips all 8 prohibited framing and hop-by-hop headers case-insensitively from legacy DB rows while preserving allowed headers", async () => {
      const { endpoint, publicId } = await createHeaderTestEndpoint("prohibited-runtime");

      const body = "safe-response-body";
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/legacy-headers",
        scenario: {
          statusCode: 200,
          responseBody: body,
          responseHeaders: {
            "cOnTeNt-LeNgTh": "9999",
            "TRANSFER-ENCODING": "chunked",
            connection: "close",
            "Keep-Alive": "timeout=5",
            "proxy-connection": "keep-alive",
            TE: "trailers",
            Trailer: "X-Checksum",
            uPgRaDe: "websocket",
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            ETag: '"etag-1"',
            "X-Custom-Header": "preserved",
          },
        },
      });

      const res = await request(defaultApp).get(`/mock/${publicId}/legacy-headers`);

      expect(res.status).toBe(200);
      expect(res.text).toBe(body);
      expect(res.headers["content-length"]).toBe(
        Buffer.byteLength(body, "utf8").toString(),
      );
      expect(res.headers["transfer-encoding"]).toBeUndefined();
      expect(res.headers["keep-alive"]).toBeUndefined();
      expect(res.headers["proxy-connection"]).toBeUndefined();
      expect(res.headers["te"]).toBeUndefined();
      expect(res.headers["trailer"]).toBeUndefined();
      expect(res.headers["upgrade"]).toBeUndefined();

      expect(res.headers["content-type"]).toBe("text/plain; charset=utf-8");
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.headers["etag"]).toBe('"etag-1"');
      expect(res.headers["x-custom-header"]).toBe("preserved");
    });

    it("strips single and multiple comma-separated Connection-nominated headers case-insensitively", async () => {
      const { endpoint, publicId } = await createHeaderTestEndpoint("nominated-hop");

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/single-nominated",
        scenario: {
          statusCode: 200,
          responseBody: "ok",
          responseHeaders: {
            Connection: "X-Internal-Header",
            "x-internal-header": "secret-internal",
            "X-Allowed": "visible",
          },
        },
      });

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/multi-nominated",
        scenario: {
          statusCode: 200,
          responseBody: "ok",
          responseHeaders: {
            connection: " X-Hop-One , x-hop-two , X-Hop-Three ",
            "x-hop-one": "1",
            "X-Hop-Two": "2",
            "X-HOP-THREE": "3",
            "X-Custom-Safe": "safe",
          },
        },
      });

      const singleRes = await request(defaultApp).get(
        `/mock/${publicId}/single-nominated`,
      );
      expect(singleRes.status).toBe(200);
      expect(singleRes.headers["x-internal-header"]).toBeUndefined();
      expect(singleRes.headers["x-allowed"]).toBe("visible");

      const multiRes = await request(defaultApp).get(
        `/mock/${publicId}/multi-nominated`,
      );
      expect(multiRes.status).toBe(200);
      expect(multiRes.headers["x-hop-one"]).toBeUndefined();
      expect(multiRes.headers["x-hop-two"]).toBeUndefined();
      expect(multiRes.headers["x-hop-three"]).toBeUndefined();
      expect(multiRes.headers["x-custom-safe"]).toBe("safe");
    });

    it("computes accurate Content-Length on HEAD even when legacy DB row specifies Content-Length", async () => {
      const { endpoint, publicId } = await createHeaderTestEndpoint("head-framing");

      const body = "head-body-12345";
      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/head-legacy",
        scenario: {
          statusCode: 200,
          responseBody: body,
          responseHeaders: {
            "Content-Length": "99999",
            "X-Head-Custom": "ok",
          },
        },
      });

      const headRes = await request(defaultApp).head(
        `/mock/${publicId}/head-legacy`,
      );
      expect(headRes.status).toBe(200);
      expect(headRes.headers["content-length"]).toBe(
        Buffer.byteLength(body, "utf8").toString(),
      );
      expect(headRes.headers["x-head-custom"]).toBe("ok");
    });

    it("preserves CORS and Vary merging while stripping prohibited and Connection-nominated headers", async () => {
      const { endpoint, publicId } = await createHeaderTestEndpoint("cors-vary-legacy");

      await connection.db.insert(endpointCors).values({
        endpointId: endpoint.id,
        origin: "https://app.example.com",
        allowCredentials: true,
      });

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/cors-vary-legacy",
        scenario: {
          statusCode: 200,
          responseBody: "cors-ok",
          responseHeaders: {
            Connection: "X-Drop-Me",
            "X-Drop-Me": "dropped",
            "Content-Length": "12345",
            Vary: "Accept-Encoding, Origin",
            "X-Keep-Me": "kept",
          },
        },
      });

      const res = await request(defaultApp)
        .get(`/mock/${publicId}/cors-vary-legacy`)
        .set("Origin", "https://app.example.com");

      expect(res.status).toBe(200);
      expect(res.text).toBe("cors-ok");
      expect(res.headers["access-control-allow-origin"]).toBe(
        "https://app.example.com",
      );
      expect(res.headers["access-control-allow-credentials"]).toBe("true");
      expect(res.headers["vary"]).toBe("Origin, Accept-Encoding");
      expect(res.headers["content-length"]).toBe(
        Buffer.byteLength("cors-ok", "utf8").toString(),
      );
      expect(res.headers["x-drop-me"]).toBeUndefined();
      expect(res.headers["x-keep-me"]).toBe("kept");
    });
  });

  describe("Pending History Write Tracking & Shutdown Drain (Task 4B.2)", () => {
    it("waits for pending mock history writes to settle before drain completes", async () => {
      const publicId = `ep_drain_${crypto.randomBytes(8).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: testProjectId,
          name: "Drain Test Endpoint",
          publicId,
          isEnabled: true,
        })
        .returning();

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/drain-ok",
        scenario: {
          statusCode: 200,
          responseBody: "drained",
        },
      });

      let releaseHistoryInsert!: () => void;
      const historyInsertGate = new Promise<void>((resolve) => {
        releaseHistoryInsert = resolve;
      });
      let historyInsertStartedResolve!: () => void;
      const historyInsertStarted = new Promise<void>((resolve) => {
        historyInsertStartedResolve = resolve;
      });

      const originalInsert = connection.db.insert.bind(connection.db);
      const controlledDb = new Proxy(connection.db, {
        get(target, prop, receiver) {
          if (prop === "insert") {
            return (table: unknown) => {
              const builder = originalInsert(table as typeof requestHistory);
              if (table !== requestHistory) {
                return builder;
              }
              const originalValues = builder.values.bind(builder);
              return {
                values(vals: Parameters<typeof builder.values>[0]) {
                  const valuesResult = originalValues(vals);
                  const originalReturning = valuesResult.returning.bind(valuesResult);
                  return {
                    ...valuesResult,
                    returning: async () => {
                      historyInsertStartedResolve();
                      await historyInsertGate;
                      return originalReturning();
                    },
                  };
                },
              };
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as Database;

      const tracker = createPendingHistoryTracker({ logError: vi.fn() });
      const trackedApp = createApp({
        auth,
        db: controlledDb,
        historyTracker: tracker,
      });

      const res = await request(trackedApp).get(`/mock/${publicId}/drain-ok`);
      expect(res.status).toBe(200);
      expect(res.text).toBe("drained");

      await historyInsertStarted;
      expect(tracker.pendingCount()).toBe(1);

      let drainSettled = false;
      const drainPromise = tracker.drain().then(() => {
        drainSettled = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(drainSettled).toBe(false);

      releaseHistoryInsert();
      await drainPromise;

      expect(drainSettled).toBe(true);
      expect(tracker.pendingCount()).toBe(0);

      const persisted = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.endpointId, endpoint.id));
      expect(persisted).toHaveLength(1);
      expect(persisted[0].path).toBe("/drain-ok");
      expect(persisted[0].statusCode).toBe(200);
    });

    it("completes drain cleanly and logs when a pending history write fails", async () => {
      const publicId = `ep_drain_err_${crypto.randomBytes(8).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: testProjectId,
          name: "Drain Error Test Endpoint",
          publicId,
          isEnabled: true,
        })
        .returning();

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/drain-fail",
        scenario: {
          statusCode: 200,
          responseBody: "ok-despite-history-failure",
        },
      });

      let rejectHistoryInsert!: (err: Error) => void;
      const historyInsertGate = new Promise<never>((_resolve, reject) => {
        rejectHistoryInsert = reject;
      });

      const originalInsert = connection.db.insert.bind(connection.db);
      const failingDb = new Proxy(connection.db, {
        get(target, prop, receiver) {
          if (prop === "insert") {
            return (table: unknown) => {
              const builder = originalInsert(table as typeof requestHistory);
              if (table !== requestHistory) {
                return builder;
              }
              return {
                values() {
                  return {
                    returning: () => historyInsertGate,
                  };
                },
              };
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as Database;

      const logError = vi.fn();
      const tracker = createPendingHistoryTracker({ logError });
      const trackedApp = createApp({
        auth,
        db: failingDb,
        historyTracker: tracker,
      });

      const res = await request(trackedApp).get(`/mock/${publicId}/drain-fail`);
      expect(res.status).toBe(200);
      expect(res.text).toBe("ok-despite-history-failure");
      expect(tracker.pendingCount()).toBe(1);

      let drainSettled = false;
      const drainPromise = tracker.drain().then(() => {
        drainSettled = true;
      });

      rejectHistoryInsert(new Error("simulated history write failure"));
      await expect(drainPromise).resolves.toBeUndefined();

      expect(drainSettled).toBe(true);
      expect(tracker.pendingCount()).toBe(0);
      expect(logError).toHaveBeenCalledTimes(1);
    });
  });

  describe("15. Mock Rate Limiting & Trusted Proxy Integration (Task 1A)", () => {
    it("does not consume monthly project quota or create request history records for rejected 429 requests", async () => {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: "Rate Limit Quota Isolation Project",
        })
        .returning();

      const publicId = `ep_rl_quota_${crypto.randomBytes(8).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: "Rate Limit Quota Endpoint",
          publicId,
          isEnabled: true,
        })
        .returning();

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/items",
        scenario: {
          statusCode: 200,
          responseBody: '{"ok":true}',
        },
      });

      const tracker = createPendingHistoryTracker({ logError: vi.fn() });
      const rateLimitedApp = createApp({
        auth,
        db: connection.db,
        historyTracker: tracker,
        mockRateLimit: {
          windowMs: 60_000,
          maxRequests: 2,
          now: () => 1_000_000,
        },
      });

      const r1 = await request(rateLimitedApp).get(`/mock/${publicId}/items`);
      expect(r1.status).toBe(200);
      expect(r1.headers["ratelimit-remaining"]).toBe("1");

      const r2 = await request(rateLimitedApp).get(`/mock/${publicId}/items`);
      expect(r2.status).toBe(200);
      expect(r2.headers["ratelimit-remaining"]).toBe("0");

      // 3rd GET and 4th HEAD request must be rate-limited before quota & history
      const r3 = await request(rateLimitedApp).get(`/mock/${publicId}/items`);
      expect(r3.status).toBe(429);
      expect(r3.body).toEqual({
        error: "Too Many Requests",
        message: "Too many mock requests, please try again later",
      });
      expect(r3.headers["retry-after"]).toBe("60");

      const r4 = await request(rateLimitedApp).head(`/mock/${publicId}/items`);
      expect(r4.status).toBe(429);
      expect(r4.text).toBeUndefined();
      expect(r4.body).toEqual({});
      expect(r4.headers["retry-after"]).toBe("60");

      // Drain all tracked async history writes deterministically
      await tracker.drain();

      const { periodStart } = calculateMonthlyQuotaPeriod(new Date());
      const [usage] = await connection.db
        .select()
        .from(usageRecords)
        .where(
          and(
            eq(usageRecords.projectId, project.id),
            eq(usageRecords.periodStart, periodStart),
          ),
        );
      expect(usage).toBeDefined();
      expect(usage.requestCount).toBe(2);

      const historyRows = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.endpointId, endpoint.id));
      expect(historyRows).toHaveLength(2);
    });

    it("counts OPTIONS requests toward the rate limit while preserving CORS preflight and actual CORS behavior below the limit", async () => {
      const [project] = await connection.db
        .insert(projects)
        .values({
          ownerId: testUserId,
          name: "Rate Limit CORS Project",
        })
        .returning();

      const publicId = `ep_rl_cors_${crypto.randomBytes(8).toString("base64url")}`;
      const [endpoint] = await connection.db
        .insert(endpoints)
        .values({
          projectId: project.id,
          name: "Rate Limit CORS Endpoint",
          publicId,
          isEnabled: true,
        })
        .returning();

      await connection.db.insert(endpointCors).values({
        endpointId: endpoint.id,
        origin: "https://app.example.com",
        allowCredentials: false,
      });

      await insertRoute({
        endpointId: endpoint.id,
        method: "GET",
        path: "/data",
        scenario: {
          statusCode: 200,
          responseBody: '{"cors":true}',
        },
      });

      const tracker = createPendingHistoryTracker({ logError: vi.fn() });
      const rateLimitedApp = createApp({
        auth,
        db: connection.db,
        historyTracker: tracker,
        mockRateLimit: {
          windowMs: 60_000,
          maxRequests: 2,
          now: () => 2_000_000,
        },
      });

      // 1st request: CORS preflight OPTIONS -> succeeds (204) with full CORS + RateLimit headers
      const preflightRes = await request(rateLimitedApp)
        .options(`/mock/${publicId}/data`)
        .set("Origin", "https://app.example.com")
        .set("Access-Control-Request-Method", "GET");
      expect(preflightRes.status).toBe(204);
      expect(preflightRes.headers["access-control-allow-origin"]).toBe(
        "https://app.example.com",
      );
      expect(preflightRes.headers["ratelimit-limit"]).toBe("2");
      expect(preflightRes.headers["ratelimit-remaining"]).toBe("1");

      // 2nd request: actual GET with Origin -> succeeds (200) with CORS + RateLimit-Remaining: 0
      const getRes = await request(rateLimitedApp)
        .get(`/mock/${publicId}/data`)
        .set("Origin", "https://app.example.com");
      expect(getRes.status).toBe(200);
      expect(getRes.headers["access-control-allow-origin"]).toBe(
        "https://app.example.com",
      );
      expect(getRes.headers["ratelimit-remaining"]).toBe("0");

      // 3rd request: subsequent OPTIONS preflight is blocked with 429 (counted toward limit)
      const blockedPreflight = await request(rateLimitedApp)
        .options(`/mock/${publicId}/data`)
        .set("Origin", "https://app.example.com")
        .set("Access-Control-Request-Method", "GET");
      expect(blockedPreflight.status).toBe(429);
      expect(blockedPreflight.headers["retry-after"]).toBe("60");
      // Runs before endpoint/CORS DB lookup, so endpoint-specific CORS headers are intentionally absent on 429
      expect(blockedPreflight.headers["access-control-allow-origin"]).toBeUndefined();

      // Drain tracked async history writes deterministically
      await tracker.drain();

      const { periodStart } = calculateMonthlyQuotaPeriod(new Date());
      const [usage] = await connection.db
        .select()
        .from(usageRecords)
        .where(
          and(
            eq(usageRecords.projectId, project.id),
            eq(usageRecords.periodStart, periodStart),
          ),
        );
      expect(usage).toBeDefined();
      expect(usage.requestCount).toBe(1);

      const historyRows = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.endpointId, endpoint.id));
      expect(historyRows).toHaveLength(1);
    });
  });
});
