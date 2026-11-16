import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createAuth } from "../auth/auth.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  endpoints,
  projects,
  routes,
  scenarios,
  user,
} from "../db/schema.js";
import type { MockResolvedRequest } from "./mock.types.js";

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
    defaultApp = createApp({ auth, db: connection.db });

    // 2. App with spy dispatch handler for inspecting internal resolution context
    spyApp = createApp({
      auth,
      db: connection.db,
      mockDispatchHandler: (req, res, next) => {
        lastCapturedRequest = req;
        // Delegate to default scenario dispatcher after capturing context
        const { defaultScenario } = req.mockContext;
        if (!defaultScenario) {
          res.status(500).json({
            error: "Internal Server Error",
            message: "An unexpected error occurred",
          });
          return;
        }

        res.status(defaultScenario.statusCode);
        if (defaultScenario.responseHeaders) {
          for (const [k, v] of Object.entries(defaultScenario.responseHeaders)) {
            res.setHeader(k, v);
          }
        }

        if (req.method.toUpperCase() === "HEAD") {
          if (
            defaultScenario.responseBody !== null &&
            !res.getHeader("content-length")
          ) {
            res.setHeader(
              "content-length",
              Buffer.byteLength(defaultScenario.responseBody, "utf8"),
            );
          }
          res.end();
          return;
        }

        if (defaultScenario.responseBody === null) {
          res.end();
          return;
        }

        res.send(defaultScenario.responseBody);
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
      responseHeaders?: Record<string, string> | null;
      responseBody?: string | null;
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
        delayMs: 0,
        priority: null,
        responseBody: scenario ? (scenario.responseBody ?? null) : null,
        responseHeaders: scenario ? (scenario.responseHeaders ?? null) : null,
        failureType: null,
      })
      .returning();

    return { route: newRoute, scenario: newScenario };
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
});
