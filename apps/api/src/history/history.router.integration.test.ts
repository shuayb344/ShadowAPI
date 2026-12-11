import crypto from "node:crypto";
import { eq } from "drizzle-orm";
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
  requestHistory,
  routes,
  scenarios,
  user,
} from "../db/schema.js";

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase("Endpoint History Retrieval (GET /api/projects/:projectId/endpoints/:endpointId/history)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // User A (primary test user)
  let userAId: string;
  let userACookie: string;
  let projectA1Id: string;
  let projectA2Id: string;
  let endpointA1Id: string;
  let endpointA2Id: string; // Sibling endpoint under projectA1
  let routeA1Id: string;
  let routeA2Id: string;
  let scenarioA1Id: string;
  let scenarioA2Id: string;

  // User B (secondary user for ownership isolation)
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;
  let endpointBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-history-router-integration-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `hist-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
    const userARes = await request(app)
      .post("/api/auth/sign-up/email")
      .send({
        email: userAEmail,
        password: "Password123!",
        name: "User A",
      });
    expect(userARes.status).toBe(200);
    userACookie = extractCookies(userARes);
    userAId = userARes.body.user.id;

    // Register User B
    const userBEmail = `hist-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
    const userBRes = await request(app)
      .post("/api/auth/sign-up/email")
      .send({
        email: userBEmail,
        password: "Password123!",
        name: "User B",
      });
    expect(userBRes.status).toBe(200);
    userBCookie = extractCookies(userBRes);
    userBId = userBRes.body.user.id;

    // Project A1 under User A
    projectA1Id = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectA1Id,
      name: "Project A1",
      ownerId: userAId,
    });

    // Project A2 under User A
    projectA2Id = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectA2Id,
      name: "Project A2",
      ownerId: userAId,
    });

    // Project B under User B
    projectBId = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectBId,
      name: "Project B",
      ownerId: userBId,
    });

    // Endpoint A1 under Project A1
    endpointA1Id = crypto.randomUUID();
    await connection.db.insert(endpoints).values({
      id: endpointA1Id,
      projectId: projectA1Id,
      name: "Endpoint A1",
      publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
      isEnabled: true,
    });

    // Endpoint A2 under Project A1 (sibling)
    endpointA2Id = crypto.randomUUID();
    await connection.db.insert(endpoints).values({
      id: endpointA2Id,
      projectId: projectA1Id,
      name: "Endpoint A2",
      publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
      isEnabled: true,
    });

    // Endpoint B under Project B
    endpointBId = crypto.randomUUID();
    await connection.db.insert(endpoints).values({
      id: endpointBId,
      projectId: projectBId,
      name: "Endpoint B",
      publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
      isEnabled: true,
    });

    // Route A1 under Endpoint A1
    routeA1Id = crypto.randomUUID();
    await connection.db.insert(routes).values({
      id: routeA1Id,
      endpointId: endpointA1Id,
      method: "GET",
      path: "/items",
      isEnabled: true,
    });

    // Route A2 under Endpoint A1
    routeA2Id = crypto.randomUUID();
    await connection.db.insert(routes).values({
      id: routeA2Id,
      endpointId: endpointA1Id,
      method: "POST",
      path: "/items",
      isEnabled: true,
    });

    // Scenario A1 (default) under Route A1
    scenarioA1Id = crypto.randomUUID();
    await connection.db.insert(scenarios).values({
      id: scenarioA1Id,
      routeId: routeA1Id,
      name: "success",
      isDefault: true,
      statusCode: 200,
    });

    // Scenario A2 under Route A2
    scenarioA2Id = crypto.randomUUID();
    await connection.db.insert(scenarios).values({
      id: scenarioA2Id,
      routeId: routeA2Id,
      name: "created",
      isDefault: false,
      priority: 10,
      statusCode: 201,
    });
  });

  afterAll(async () => {
    if (connection) {
      if (userAId) {
        await connection.db.delete(user).where(eq(user.id, userAId));
      }
      if (userBId) {
        await connection.db.delete(user).where(eq(user.id, userBId));
      }
      await connection.close();
    }
  });

  describe("Authentication & Authorization", () => {
    it("rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app).get(
        `/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`,
      );

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", "better-auth.session_token=invalid-session-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects malformed project UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/not-a-uuid/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
    });

    it("rejects malformed endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/not-a-uuid/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
    });

    it("returns generic HTTP 404 when project does not exist", async () => {
      const missingProjectId = crypto.randomUUID();
      const res = await request(app)
        .get(`/api/projects/${missingProjectId}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns generic HTTP 404 when project belongs to another user", async () => {
      // User B tries to access User A's project
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userBCookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns generic HTTP 404 when endpoint does not exist", async () => {
      const missingEndpointId = crypto.randomUUID();
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${missingEndpointId}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns generic HTTP 404 when endpoint belongs to another project of same user (cross-project mismatch)", async () => {
      // Endpoint A1 is under Project A1, requested with Project A2
      const res = await request(app)
        .get(`/api/projects/${projectA2Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns generic HTTP 404 when endpoint belongs to another user's project (cross-user mismatch)", async () => {
      // Endpoint B is under User B's Project B, requested under User A's Project A1
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointBId}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });
  });

  describe("Query Parameter Validation", () => {
    it("rejects limit less than 1 with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?limit=0`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Limit must be at least 1");
    });

    it("rejects limit greater than 100 with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?limit=101`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Limit must be at most 100");
    });

    it("rejects non-integer limit with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?limit=abc`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects negative offset with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=-1`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Offset must be non-negative");
    });

    it("rejects non-integer offset with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=xyz`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects fractional offset with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=0.5`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects an offset above the maximum with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=1000001`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Offset must be at most 1000000");
    });

    it.each(["1000000000000000000000", "9223372036854775808"])(
      "rejects an extremely large offset %s with HTTP 400 rather than a database error",
      async (offset) => {
        const res = await request(app)
          .get(
            `/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=${offset}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      },
    );

    it("accepts the maximum offset of 1,000,000 and returns an empty page", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=1000000`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.history).toEqual([]);
      expect(res.body.pagination).toEqual({
        limit: 50,
        offset: 1_000_000,
        total: expect.any(Number),
        hasMore: false,
      });
    });

    it("rejects malformed routeId UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?routeId=bad-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid route ID format");
    });

    it("rejects malformed scenarioId UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?scenarioId=bad-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid scenario ID format");
    });

    it("rejects statusCode outside 100-599 with HTTP 400", async () => {
      const resLow = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?statusCode=99`)
        .set("Cookie", userACookie);
      expect(resLow.status).toBe(400);
      expect(resLow.body.error).toBe("Bad Request");

      const resHigh = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?statusCode=600`)
        .set("Cookie", userACookie);
      expect(resHigh.status).toBe(400);
      expect(resHigh.body.error).toBe("Bad Request");
    });

    it("rejects unsupported httpMethod with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?httpMethod=PATCHES`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects unsupported failureType with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?failureType=server_crash`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects unknown query parameters with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?unknownParam=value`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("rejects empty numeric query parameters with HTTP 400", async () => {
      const limitRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?limit=`)
        .set("Cookie", userACookie);
      expect(limitRes.status).toBe(400);
      expect(limitRes.body).toEqual({
        error: "Bad Request",
        message: "Limit must be a number",
        details: expect.any(Array),
      });

      const offsetRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=`)
        .set("Cookie", userACookie);
      expect(offsetRes.status).toBe(400);
      expect(offsetRes.body).toEqual({
        error: "Bad Request",
        message: "Offset must be a number",
        details: expect.any(Array),
      });

      const statusRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?statusCode=`)
        .set("Cookie", userACookie);
      expect(statusRes.status).toBe(400);
      expect(statusRes.body).toEqual({
        error: "Bad Request",
        message: "Status code must be a number",
        details: expect.any(Array),
      });
    });

    it("rejects whitespace-only numeric query parameters with HTTP 400", async () => {
      const limitRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?limit=%20`)
        .set("Cookie", userACookie);
      expect(limitRes.status).toBe(400);
      expect(limitRes.body).toEqual({
        error: "Bad Request",
        message: "Limit must be a number",
        details: expect.any(Array),
      });

      const offsetRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?offset=%20`)
        .set("Cookie", userACookie);
      expect(offsetRes.status).toBe(400);
      expect(offsetRes.body).toEqual({
        error: "Bad Request",
        message: "Offset must be a number",
        details: expect.any(Array),
      });

      const statusRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?statusCode=%20`)
        .set("Cookie", userACookie);
      expect(statusRes.status).toBe(400);
      expect(statusRes.body).toEqual({
        error: "Bad Request",
        message: "Status code must be a number",
        details: expect.any(Array),
      });
    });
  });

  describe("Empty History Handling", () => {
    it("returns HTTP 200 with empty array and zero pagination when endpoint has no history", async () => {
      // Endpoint A2 currently has zero history
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA2Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        history: [],
        pagination: {
          limit: 50,
          offset: 0,
          total: 0,
          hasMore: false,
        },
      });
    });
  });

  describe("Data Shape, Projection & Privacy", () => {
    let sampleHistoryId: string;

    beforeAll(async () => {
      sampleHistoryId = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: sampleHistoryId,
        projectId: projectA1Id,
        endpointId: endpointA1Id,
        routeId: routeA1Id,
        scenarioId: scenarioA1Id,
        scenarioName: "success",
        httpMethod: "GET",
        path: "/items",
        statusCode: 200,
        durationMs: 42,
        delayMs: 10,
        matched: true,
        failureType: null,
        createdAt: new Date("2026-11-17T12:00:00.000Z"),
      });
    });

    it("returns exact 14 metadata fields on each record with expected types", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.history.length).toBeGreaterThanOrEqual(1);

      const record = res.body.history.find(
        (h: any) => h.id === sampleHistoryId,
      );
      expect(record).toBeDefined();

      // Check keys
      const expectedKeys = [
        "id",
        "projectId",
        "endpointId",
        "routeId",
        "scenarioId",
        "scenarioName",
        "httpMethod",
        "path",
        "statusCode",
        "durationMs",
        "delayMs",
        "matched",
        "failureType",
        "createdAt",
      ].sort();

      expect(Object.keys(record).sort()).toEqual(expectedKeys);

      expect(record.id).toBe(sampleHistoryId);
      expect(record.projectId).toBe(projectA1Id);
      expect(record.endpointId).toBe(endpointA1Id);
      expect(record.routeId).toBe(routeA1Id);
      expect(record.scenarioId).toBe(scenarioA1Id);
      expect(record.scenarioName).toBe("success");
      expect(record.httpMethod).toBe("GET");
      expect(record.path).toBe("/items");
      expect(record.statusCode).toBe(200);
      expect(record.durationMs).toBe(42);
      expect(record.delayMs).toBe(10);
      expect(record.matched).toBe(true);
      expect(record.failureType).toBeNull();
      expect(typeof record.createdAt).toBe("string");
      expect(new Date(record.createdAt).toISOString()).toBe("2026-11-17T12:00:00.000Z");
    });

    it("preserves null statusCode and failureType for failure simulation and abort records", async () => {
      const resetRecordId = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: resetRecordId,
        projectId: projectA1Id,
        endpointId: endpointA1Id,
        routeId: routeA1Id,
        scenarioId: scenarioA1Id,
        scenarioName: "success",
        httpMethod: "GET",
        path: "/items",
        statusCode: null,
        durationMs: 5,
        delayMs: 0,
        matched: true,
        failureType: "connection_reset",
        createdAt: new Date("2026-11-17T12:05:00.000Z"),
      });

      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history?failureType=connection_reset`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      const record = res.body.history.find((h: any) => h.id === resetRecordId);
      expect(record).toBeDefined();
      expect(record.statusCode).toBeNull();
      expect(record.failureType).toBe("connection_reset");
    });

    it("never exposes request bodies, response bodies, headers, or query strings", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      for (const record of res.body.history) {
        expect(record).not.toHaveProperty("requestBody");
        expect(record).not.toHaveProperty("responseBody");
        expect(record).not.toHaveProperty("headers");
        expect(record).not.toHaveProperty("requestHeaders");
        expect(record).not.toHaveProperty("responseHeaders");
        expect(record).not.toHaveProperty("queryString");
        expect(record).not.toHaveProperty("query");
        expect(record).not.toHaveProperty("cookies");
      }
    });
  });

  describe("Pagination & Stable Ordering", () => {
    let paginationEndpointId: string;
    const insertedIds: string[] = [];

    beforeAll(async () => {
      // Create dedicated endpoint with 6 records to test pagination precisely
      paginationEndpointId = crypto.randomUUID();
      await connection.db.insert(endpoints).values({
        id: paginationEndpointId,
        projectId: projectA1Id,
        name: "Pagination Test Endpoint",
        publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
        isEnabled: true,
      });

      const baseTime = new Date("2026-11-17T10:00:00.000Z").getTime();

      // Insert 6 records with increasing timestamps, except two with exact same timestamp
      for (let i = 0; i < 6; i++) {
        const id = crypto.randomUUID();
        insertedIds.push(id);
        // Records 2 and 3 share exact same timestamp to test tie-breaker
        const timestampOffset = (i === 3 ? 2 : i) * 1000;
        await connection.db.insert(requestHistory).values({
          id,
          projectId: projectA1Id,
          endpointId: paginationEndpointId,
          routeId: routeA1Id,
          scenarioId: scenarioA1Id,
          scenarioName: "success",
          httpMethod: "GET",
          path: `/item-${i}`,
          statusCode: 200,
          durationMs: 10 + i,
          delayMs: 0,
          matched: true,
          createdAt: new Date(baseTime + timestampOffset),
        });
      }
    });

    it("applies default limit=50 and offset=0 when query parameters are omitted", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${paginationEndpointId}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.history.length).toBe(6);
      expect(res.body.pagination).toEqual({
        limit: 50,
        offset: 0,
        total: 6,
        hasMore: false,
      });
    });

    it("correctly handles custom limit and offset across multiple pages", async () => {
      // Page 1: limit 2, offset 0
      const page1Res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${paginationEndpointId}/history?limit=2&offset=0`)
        .set("Cookie", userACookie);

      expect(page1Res.status).toBe(200);
      expect(page1Res.body.history.length).toBe(2);
      expect(page1Res.body.pagination).toEqual({
        limit: 2,
        offset: 0,
        total: 6,
        hasMore: true,
      });

      // Page 2: limit 2, offset 2
      const page2Res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${paginationEndpointId}/history?limit=2&offset=2`)
        .set("Cookie", userACookie);

      expect(page2Res.status).toBe(200);
      expect(page2Res.body.history.length).toBe(2);
      expect(page2Res.body.pagination).toEqual({
        limit: 2,
        offset: 2,
        total: 6,
        hasMore: true,
      });

      // Page 3: limit 2, offset 4 (last page)
      const page3Res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${paginationEndpointId}/history?limit=2&offset=4`)
        .set("Cookie", userACookie);

      expect(page3Res.status).toBe(200);
      expect(page3Res.body.history.length).toBe(2);
      expect(page3Res.body.pagination).toEqual({
        limit: 2,
        offset: 4,
        total: 6,
        hasMore: false,
      });

      // Disjoint check: items on page 1 and page 2 must have no overlap
      const p1Ids = page1Res.body.history.map((h: any) => h.id);
      const p2Ids = page2Res.body.history.map((h: any) => h.id);
      const p3Ids = page3Res.body.history.map((h: any) => h.id);

      for (const id of p1Ids) {
        expect(p2Ids).not.toContain(id);
        expect(p3Ids).not.toContain(id);
      }
      for (const id of p2Ids) {
        expect(p3Ids).not.toContain(id);
      }
    });

    it("strictly orders records by createdAt DESC, id DESC with deterministic tie-breaking", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${paginationEndpointId}/history?limit=10`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      const history = res.body.history;
      expect(history.length).toBe(6);

      for (let i = 0; i < history.length - 1; i++) {
        const current = history[i];
        const next = history[i + 1];
        const currentTime = new Date(current.createdAt).getTime();
        const nextTime = new Date(next.createdAt).getTime();

        if (currentTime === nextTime) {
          // Timestamp tie: id must be descending
          expect(current.id > next.id).toBe(true);
        } else {
          expect(currentTime).toBeGreaterThan(nextTime);
        }
      }
    });
  });

  describe("Query Filtering", () => {
    let filterEndpointId: string;
    let rec1Id: string;
    let rec2Id: string;
    let rec3Id: string;
    let rec4Id: string;

    beforeAll(async () => {
      filterEndpointId = crypto.randomUUID();
      await connection.db.insert(endpoints).values({
        id: filterEndpointId,
        projectId: projectA1Id,
        name: "Filter Test Endpoint",
        publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
        isEnabled: true,
      });

      rec1Id = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: rec1Id,
        projectId: projectA1Id,
        endpointId: filterEndpointId,
        routeId: routeA1Id,
        scenarioId: scenarioA1Id,
        scenarioName: "success",
        httpMethod: "GET",
        path: "/items",
        statusCode: 200,
        durationMs: 10,
        matched: true,
        failureType: null,
        createdAt: new Date("2026-11-17T14:00:00.000Z"),
      });

      rec2Id = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: rec2Id,
        projectId: projectA1Id,
        endpointId: filterEndpointId,
        routeId: routeA2Id,
        scenarioId: scenarioA2Id,
        scenarioName: "created",
        httpMethod: "POST",
        path: "/items",
        statusCode: 201,
        durationMs: 20,
        matched: true,
        failureType: null,
        createdAt: new Date("2026-11-17T14:01:00.000Z"),
      });

      rec3Id = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: rec3Id,
        projectId: projectA1Id,
        endpointId: filterEndpointId,
        routeId: routeA1Id,
        scenarioId: scenarioA1Id,
        scenarioName: "success",
        httpMethod: "GET",
        path: "/items",
        statusCode: 504,
        durationMs: 5005,
        matched: true,
        failureType: "timeout",
        createdAt: new Date("2026-11-17T14:02:00.000Z"),
      });

      rec4Id = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: rec4Id,
        projectId: projectA1Id,
        endpointId: filterEndpointId,
        routeId: routeA2Id,
        scenarioId: scenarioA2Id,
        scenarioName: "created",
        httpMethod: "POST",
        path: "/items",
        statusCode: null,
        durationMs: 15,
        matched: true,
        failureType: "connection_reset",
        createdAt: new Date("2026-11-17T14:03:00.000Z"),
      });
    });

    it("filters correctly by routeId and updates total in pagination", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?routeId=${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.history.length).toBe(2);
      expect(res.body.history.every((h: any) => h.routeId === routeA1Id)).toBe(true);
    });

    it("filters correctly by scenarioId and updates total in pagination", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?scenarioId=${scenarioA2Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.history.length).toBe(2);
      expect(res.body.history.every((h: any) => h.scenarioId === scenarioA2Id)).toBe(true);
    });

    it("filters correctly by statusCode", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?statusCode=504`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(1);
      expect(res.body.history[0].id).toBe(rec3Id);
      expect(res.body.history[0].statusCode).toBe(504);
    });

    it("filters correctly by httpMethod", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?httpMethod=POST`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(2);
      expect(res.body.history.every((h: any) => h.httpMethod === "POST")).toBe(true);
    });

    it("filters correctly by failureType", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?failureType=connection_reset`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(1);
      expect(res.body.history[0].id).toBe(rec4Id);
      expect(res.body.history[0].failureType).toBe("connection_reset");
    });

    it("combines multiple filters correctly with AND logic", async () => {
      const res = await request(app)
        .get(
          `/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?routeId=${routeA1Id}&httpMethod=GET&statusCode=200`,
        )
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(1);
      expect(res.body.history[0].id).toBe(rec1Id);
    });

    it("returns empty history with zero total when filter matches no records", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${filterEndpointId}/history?statusCode=404`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.history).toEqual([]);
      expect(res.body.pagination.total).toBe(0);
      expect(res.body.pagination.hasMore).toBe(false);
    });
  });

  describe("Cross-Resource Isolation", () => {
    it("excludes history records belonging to sibling endpoints", async () => {
      const siblingEndpointId = crypto.randomUUID();
      await connection.db.insert(endpoints).values({
        id: siblingEndpointId,
        projectId: projectA1Id,
        name: "Sibling Isolation Endpoint",
        publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
        isEnabled: true,
      });

      const siblingRecId = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: siblingRecId,
        projectId: projectA1Id,
        endpointId: siblingEndpointId,
        httpMethod: "GET",
        path: "/sibling",
        statusCode: 200,
        durationMs: 10,
        matched: true,
      });

      // Target endpoint query must NOT return sibling's record
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      const found = res.body.history.find((h: any) => h.id === siblingRecId);
      expect(found).toBeUndefined();
    });

    it("excludes history records belonging to endpoints in other projects and users", async () => {
      const userBRecId = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: userBRecId,
        projectId: projectBId,
        endpointId: endpointBId,
        httpMethod: "GET",
        path: "/user-b",
        statusCode: 200,
        durationMs: 10,
        matched: true,
      });

      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      const found = res.body.history.find((h: any) => h.id === userBRecId);
      expect(found).toBeUndefined();
    });
  });

  describe("Preserved Historical Records (ON DELETE SET NULL)", () => {
    it("returns historical records with routeId=null and scenarioId=null when route was deleted", async () => {
      const deletedRouteEndpointId = crypto.randomUUID();
      await connection.db.insert(endpoints).values({
        id: deletedRouteEndpointId,
        projectId: projectA1Id,
        name: "Route Cascade Endpoint",
        publicId: `ep_${crypto.randomBytes(16).toString("base64url")}`,
        isEnabled: true,
      });

      const tempRouteId = crypto.randomUUID();
      await connection.db.insert(routes).values({
        id: tempRouteId,
        endpointId: deletedRouteEndpointId,
        method: "DELETE",
        path: "/temp",
        isEnabled: true,
      });

      const tempScenarioId = crypto.randomUUID();
      await connection.db.insert(scenarios).values({
        id: tempScenarioId,
        routeId: tempRouteId,
        name: "temp-scenario",
        isDefault: true,
        statusCode: 204,
      });

      const auditRecId = crypto.randomUUID();
      await connection.db.insert(requestHistory).values({
        id: auditRecId,
        projectId: projectA1Id,
        endpointId: deletedRouteEndpointId,
        routeId: tempRouteId,
        scenarioId: tempScenarioId,
        scenarioName: "temp-scenario",
        httpMethod: "DELETE",
        path: "/temp",
        statusCode: 204,
        durationMs: 12,
        matched: true,
      });

      // Delete the route: PostgreSQL foreign key ON DELETE SET NULL triggers on request_history
      await connection.db.delete(routes).where(eq(routes.id, tempRouteId));

      // Query history for deletedRouteEndpointId
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${deletedRouteEndpointId}/history`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.history.length).toBe(1);

      const record = res.body.history[0];
      expect(record.id).toBe(auditRecId);
      expect(record.routeId).toBeNull();
      expect(record.scenarioId).toBeNull();
      expect(record.scenarioName).toBe("temp-scenario");
      expect(record.statusCode).toBe(204);
      expect(record.path).toBe("/temp");
      expect(record.httpMethod).toBe("DELETE");
    });
  });
});
