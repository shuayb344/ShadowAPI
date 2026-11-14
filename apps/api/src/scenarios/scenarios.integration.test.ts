import crypto from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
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
  scenarioConditions,
  scenarios,
  user,
} from "../db/schema.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase(
  "Scenario Listing Endpoint (GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // Primary test user
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let endpointAId: string;
    let routeAId: string;

    // Secondary project under User A for project-mismatch testing
    let projectA2Id: string;

    // Sibling endpoint under Project A for endpoint-mismatch testing
    let endpointA2Id: string;

    // Sibling route under Endpoint A for sibling-isolation testing
    let routeA2Id: string;

    // Route under Endpoint A2 for route-mismatch testing
    let routeA3Id: string;

    // Secondary test user for ownership isolation testing
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;
    let routeBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-scenarios-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `scenario-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project A under User A
      const projARes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha" });
      expect(projARes.status).toBe(201);
      projectAId = projARes.body.id;

      // Create Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.id;

      // Create Endpoint A2 under Project A
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.id;

      // Create Route A under Endpoint A
      const routeARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/items" });
      expect(routeARes.status).toBe(201);
      routeAId = routeARes.body.route.id;

      // Create Route A2 (sibling) under Endpoint A
      const routeA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/items" });
      expect(routeA2Res.status).toBe(201);
      routeA2Id = routeA2Res.body.route.id;

      // Create Route A3 under Endpoint A2
      const routeA3Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/orders" });
      expect(routeA3Res.status).toBe(201);
      routeA3Id = routeA3Res.body.route.id;

      // Register User B
      const userBEmail = `scenario-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project B under User B
      const projBRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Project Beta" });
      expect(projBRes.status).toBe(201);
      projectBId = projBRes.body.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.id;

      // Create Route B under Endpoint B
      const routeBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/users" });
      expect(routeBRes.status).toBe(201);
      routeBId = routeBRes.body.route.id;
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

    describe("Authentication and Session Handling", () => {
      it("rejects unauthenticated request with HTTP 401", async () => {
        const res = await request(app).get(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
        );

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid session cookie with HTTP 401", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", "better-auth.session_token=invalid-session-token");

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });
    });

    describe("Path Parameter Validation", () => {
      it("rejects invalid projectId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/not-a-valid-uuid/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid project ID format");
      });

      it("rejects invalid endpointId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/invalid-uuid-endpoint/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid endpoint ID format");
      });

      it("rejects invalid routeId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/not-a-route-uuid/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid route ID format");
      });
    });

    describe("Hierarchy Verification and 404 Masking", () => {
      it("returns generic 404 for nonexistent projectId", async () => {
        const fakeProjectId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${fakeProjectId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });

      it("returns generic 404 for foreign-owned project (User B's project accessed by User A)", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });

      it("returns generic 404 for nonexistent endpointId", async () => {
        const fakeEndpointId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${fakeEndpointId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });

      it("returns generic 404 when endpoint belongs to a different project (mismatch)", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectA2Id}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });

      it("returns generic 404 for nonexistent routeId", async () => {
        const fakeRouteId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${fakeRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });

      it("returns generic 404 when route belongs to a different endpoint (mismatch)", async () => {
        // routeA3 belongs to endpointA2, but accessed under endpointA
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA3Id}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });
      });
    });

    describe("Default Scenario Retrieval and Response Projections", () => {
      it("returns HTTP 200 with default scenario for freshly created route", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body.scenarios)).toBe(true);
        expect(res.body.scenarios).toHaveLength(1);

        const defaultScenario = res.body.scenarios[0];
        expect(defaultScenario.routeId).toBe(routeAId);
        expect(defaultScenario.name).toBe("success");
        expect(defaultScenario.isDefault).toBe(true);
        expect(defaultScenario.priority).toBeNull();
        expect(defaultScenario.statusCode).toBe(200);
        expect(defaultScenario.responseBody).toBeNull();
        expect(defaultScenario.responseHeaders).toBeNull();
        expect(defaultScenario.delayMs).toBe(0);
        expect(defaultScenario.failureType).toBeNull();
        expect(typeof defaultScenario.id).toBe("string");
        expect(typeof defaultScenario.createdAt).toBe("string");
        expect(typeof defaultScenario.updatedAt).toBe("string");
        expect(defaultScenario.conditions).toEqual([]);
      });

      it("projects exact scenario response fields without leaking internal or extraneous columns", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const scenario = res.body.scenarios[0];

        const expectedKeys = [
          "id",
          "routeId",
          "name",
          "isDefault",
          "priority",
          "statusCode",
          "responseBody",
          "responseHeaders",
          "delayMs",
          "failureType",
          "createdAt",
          "updatedAt",
          "conditions",
        ].sort();

        expect(Object.keys(scenario).sort()).toEqual(expectedKeys);
      });
    });

    describe("Multiple Scenarios, Conditions, and Exact Field Projections", () => {
      let dedicatedRouteId: string;
      let defaultScId: string;
      let customSc1Id: string;
      let customSc2Id: string;
      let cond1Id: string;
      let cond2Id: string;
      let cond3Id: string;

      beforeAll(async () => {
        // Create a dedicated route for detailed scenario testing
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/complex-scenarios" });
        expect(routeRes.status).toBe(201);
        dedicatedRouteId = routeRes.body.route.id;

        // Query default scenario ID
        const [defaultSc] = await connection.db
          .select({ id: scenarios.id })
          .from(scenarios)
          .where(eq(scenarios.routeId, dedicatedRouteId));
        defaultScId = defaultSc.id;

        // Insert custom scenario 1 (high priority)
        const [sc1] = await connection.db
          .insert(scenarios)
          .values({
            routeId: dedicatedRouteId,
            name: "unauthorized",
            isDefault: false,
            priority: 500,
            statusCode: 401,
            responseBody: JSON.stringify({ error: "Missing token" }),
            responseHeaders: { "content-type": "application/json" },
            delayMs: 20,
            failureType: "http_error",
          })
          .returning();
        customSc1Id = sc1.id;

        // Insert custom scenario 2 (lower priority)
        const [sc2] = await connection.db
          .insert(scenarios)
          .values({
            routeId: dedicatedRouteId,
            name: "rate-limited",
            isDefault: false,
            priority: 100,
            statusCode: 429,
            responseBody: JSON.stringify({ error: "Too many requests" }),
            responseHeaders: { "retry-after": "60" },
            delayMs: 10,
            failureType: null,
          })
          .returning();
        customSc2Id = sc2.id;

        // Insert conditions for scenario 1
        const [c1] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: customSc1Id,
            source: "header",
            property: "authorization",
            operator: "not_exists",
            value: null,
          })
          .returning();
        cond1Id = c1.id;

        const [c2] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: customSc1Id,
            source: "query",
            property: "api_key",
            operator: "equals",
            value: "expired-key",
          })
          .returning();
        cond2Id = c2.id;

        // Insert condition for scenario 2
        const [c3] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: customSc2Id,
            source: "body",
            property: "role",
            operator: "equals",
            value: { level: "guest", permissions: [] },
          })
          .returning();
        cond3Id = c3.id;
      });

      it("returns multiple scenarios with their attached conditions", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${dedicatedRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.scenarios).toHaveLength(3);

        const scNames = res.body.scenarios.map((s: any) => s.name);
        expect(scNames).toEqual(["success", "unauthorized", "rate-limited"]);

        const sc1 = res.body.scenarios.find((s: any) => s.id === customSc1Id);
        expect(sc1.conditions).toHaveLength(2);
        expect(sc1.conditions[0].id).toBe(cond1Id);
        expect(sc1.conditions[1].id).toBe(cond2Id);

        const sc2 = res.body.scenarios.find((s: any) => s.id === customSc2Id);
        expect(sc2.conditions).toHaveLength(1);
        expect(sc2.conditions[0].id).toBe(cond3Id);

        const defaultSc = res.body.scenarios.find(
          (s: any) => s.id === defaultScId,
        );
        expect(defaultSc.conditions).toEqual([]);
      });

      it("projects exact condition response fields without leaking internal or extraneous columns", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${dedicatedRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const sc1 = res.body.scenarios.find((s: any) => s.id === customSc1Id);
        const condition = sc1.conditions[0];

        const expectedConditionKeys = [
          "id",
          "scenarioId",
          "source",
          "property",
          "operator",
          "value",
          "createdAt",
        ].sort();

        expect(Object.keys(condition).sort()).toEqual(expectedConditionKeys);
      });
    });

    describe("Deterministic Ordering", () => {
      let orderRouteId: string;
      let scDefaultId: string;
      let scPri100Id: string;
      let scPri500OlderId: string;
      let scPri500NewerId: string;

      beforeAll(async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "PUT", path: "/deterministic-order" });
        expect(routeRes.status).toBe(201);
        orderRouteId = routeRes.body.route.id;

        const [defaultSc] = await connection.db
          .select({ id: scenarios.id })
          .from(scenarios)
          .where(eq(scenarios.routeId, orderRouteId));
        scDefaultId = defaultSc.id;

        // Insert lower priority (100) first
        const [sc100] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "pri-100",
            isDefault: false,
            priority: 100,
            statusCode: 200,
            createdAt: new Date("2026-01-01T10:00:00.000Z"),
          })
          .returning();
        scPri100Id = sc100.id;

        // Insert priority 500 older
        const [sc500Older] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "pri-500-older",
            isDefault: false,
            priority: 500,
            statusCode: 200,
            createdAt: new Date("2026-01-01T11:00:00.000Z"),
          })
          .returning();
        scPri500OlderId = sc500Older.id;

        // Insert priority 500 newer
        const [sc500Newer] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "pri-500-newer",
            isDefault: false,
            priority: 500,
            statusCode: 200,
            createdAt: new Date("2026-01-01T12:00:00.000Z"),
          })
          .returning();
        scPri500NewerId = sc500Newer.id;
      });

      it("orders scenarios: 1. default first, 2. priority DESC, 3. createdAt ASC, 4. id ASC", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${orderRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const scenarioIds = res.body.scenarios.map((s: any) => s.id);

        expect(scenarioIds).toEqual([
          scDefaultId,
          scPri500OlderId,
          scPri500NewerId,
          scPri100Id,
        ]);
      });

      it("breaks priority and createdAt ties deterministically using id ASC", async () => {
        const tieTimestamp = new Date("2026-01-01T15:00:00.000Z");
        const [scTie1] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "pri-700-tie-1",
            isDefault: false,
            priority: 700,
            statusCode: 200,
            createdAt: tieTimestamp,
          })
          .returning();

        const [scTie2] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "pri-700-tie-2",
            isDefault: false,
            priority: 700,
            statusCode: 200,
            createdAt: tieTimestamp,
          })
          .returning();

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${orderRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        const tieScenarioIds = res.body.scenarios
          .map((s: any) => s.id)
          .filter((id: string) => id === scTie1.id || id === scTie2.id);

        const expectedTieOrder = [scTie1.id, scTie2.id].sort((a, b) =>
          a.localeCompare(b),
        );
        expect(tieScenarioIds).toEqual(expectedTieOrder);
      });

      it("orders conditions deterministically: 1. createdAt ASC, 2. id ASC", async () => {
        // Insert conditions with distinct timestamps under scPri100Id
        const [cOlder] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: scPri100Id,
            source: "header",
            property: "x-older",
            operator: "exists",
            value: null,
            createdAt: new Date("2026-01-01T08:00:00.000Z"),
          })
          .returning();

        const [cNewer] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: scPri100Id,
            source: "query",
            property: "newer",
            operator: "exists",
            value: null,
            createdAt: new Date("2026-01-01T09:00:00.000Z"),
          })
          .returning();

        // Insert at least two conditions with identical createdAt timestamps to verify id ASC tie-breaking
        const tieTimestamp = new Date("2026-01-01T10:00:00.000Z");
        const [cTieA] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: scPri100Id,
            source: "header",
            property: "tie-a",
            operator: "exists",
            value: null,
            createdAt: tieTimestamp,
          })
          .returning();

        const [cTieB] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: scPri100Id,
            source: "header",
            property: "tie-b",
            operator: "exists",
            value: null,
            createdAt: tieTimestamp,
          })
          .returning();

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${orderRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const sc100 = res.body.scenarios.find(
          (s: any) => s.id === scPri100Id,
        );

        const expectedTieOrder = [cTieA.id, cTieB.id].sort((a, b) =>
          a.localeCompare(b),
        );

        expect(sc100.conditions.map((c: any) => c.id)).toEqual([
          cOlder.id,
          cNewer.id,
          ...expectedTieOrder,
        ]);
      });
    });

    describe("JSONB Values and Type Preservation", () => {
      let jsonRouteId: string;
      let scId: string;

      beforeAll(async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/jsonb-tests" });
        expect(routeRes.status).toBe(201);
        jsonRouteId = routeRes.body.route.id;

        const [sc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: jsonRouteId,
            name: "jsonb-scenario",
            isDefault: false,
            priority: 250,
            statusCode: 200,
            responseHeaders: { "x-custom": "header-value", "x-numeric": "123" },
          })
          .returning();
        scId = sc.id;

        // Condition 1: operator equals with JSON null value ('null'::jsonb)
        await connection.db.insert(scenarioConditions).values({
          scenarioId: scId,
          source: "body",
          property: "nullable_field",
          operator: "equals",
          value: sql`'null'::jsonb`,
        });

        // Condition 2: operator not_exists with SQL NULL value
        await connection.db.insert(scenarioConditions).values({
          scenarioId: scId,
          source: "header",
          property: "x-token",
          operator: "not_exists",
          value: null,
        });

        // Condition 3: operator equals with number value
        await connection.db.insert(scenarioConditions).values({
          scenarioId: scId,
          source: "body",
          property: "age",
          operator: "equals",
          value: 42,
        });

        // Condition 4: operator equals with boolean true
        await connection.db.insert(scenarioConditions).values({
          scenarioId: scId,
          source: "body",
          property: "is_admin",
          operator: "equals",
          value: true,
        });

        // Condition 5: operator equals with nested JSON object
        await connection.db.insert(scenarioConditions).values({
          scenarioId: scId,
          source: "body",
          property: "profile",
          operator: "equals",
          value: { role: "admin", flags: [1, 2, 3] },
        });
      });

      it("preserves JSONB scalar types, booleans, numbers, nested objects, and null values", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${jsonRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const sc = res.body.scenarios.find((s: any) => s.id === scId);

        expect(sc.responseHeaders).toEqual({
          "x-custom": "header-value",
          "x-numeric": "123",
        });

        expect(sc.conditions).toHaveLength(5);

        const nullCond = sc.conditions.find(
          (c: any) => c.property === "nullable_field",
        );
        expect(nullCond.value).toBeNull();

        const notExistsCond = sc.conditions.find(
          (c: any) => c.property === "x-token",
        );
        expect(notExistsCond.value).toBeNull();

        const numCond = sc.conditions.find((c: any) => c.property === "age");
        expect(numCond.value).toBe(42);
        expect(typeof numCond.value).toBe("number");

        const boolCond = sc.conditions.find(
          (c: any) => c.property === "is_admin",
        );
        expect(boolCond.value).toBe(true);
        expect(typeof boolCond.value).toBe("boolean");

        const objCond = sc.conditions.find(
          (c: any) => c.property === "profile",
        );
        expect(objCond.value).toEqual({ role: "admin", flags: [1, 2, 3] });
      });

      it("verifies JSON null and SQL NULL are stored distinctly in PostgreSQL and both serialize to JSON null", async () => {
        // Direct PostgreSQL inspection verifying distinct column storage
        const [dbNullCond] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            isJsonNull: sql<boolean>`${scenarioConditions.value} = 'null'::jsonb`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, scId),
              eq(scenarioConditions.property, "nullable_field"),
            ),
          );

        const [dbNotExistsCond] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            isJsonNull: sql<boolean>`${scenarioConditions.value} = 'null'::jsonb`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, scId),
              eq(scenarioConditions.property, "x-token"),
            ),
          );

        // PostgreSQL distinctly stores JSON null as a non-null JSONB datum with jsonb_typeof = 'null'
        expect(dbNullCond.isSqlNull).toBe(false);
        expect(dbNullCond.isJsonNull).toBe(true);
        expect(dbNullCond.jsonbType).toBe("null");

        // PostgreSQL distinctly stores SQL NULL as an empty column (isSqlNull = true)
        expect(dbNotExistsCond.isSqlNull).toBe(true);
        expect(dbNotExistsCond.isJsonNull).toBeNull(); // NULL = 'null'::jsonb is NULL in ternary SQL
        expect(dbNotExistsCond.jsonbType).toBeNull();

        // Query via HTTP endpoint
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${jsonRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        const sc = res.body.scenarios.find((s: any) => s.id === scId);

        const httpNullCond = sc.conditions.find(
          (c: any) => c.property === "nullable_field",
        );
        const httpNotExistsCond = sc.conditions.find(
          (c: any) => c.property === "x-token",
        );

        // Both serialize to JSON null in the HTTP response; the HTTP JSON payload
        // itself cannot and does not distinguish JSON null from SQL NULL
        expect(httpNullCond.value).toBeNull();
        expect(httpNotExistsCond.value).toBeNull();
      });
    });

    describe("Empty Scenario Collection and Route Isolation", () => {
      let emptyRouteId: string;

      beforeAll(async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "DELETE", path: "/will-be-empty" });
        expect(routeRes.status).toBe(201);
        emptyRouteId = routeRes.body.route.id;

        // Manually delete the default scenario to simulate a route with zero scenarios
        await connection.db
          .delete(scenarios)
          .where(eq(scenarios.routeId, emptyRouteId));
      });

      it("returns HTTP 200 with { scenarios: [] } when a valid route has 0 scenarios", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${emptyRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ scenarios: [] });
      });

      it("isolates scenario listings across sibling routes under the same endpoint", async () => {
        const resRouteA = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        const resRouteA2 = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA2Id}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(resRouteA.status).toBe(200);
        expect(resRouteA2.status).toBe(200);

        const idsA = resRouteA.body.scenarios.map((s: any) => s.id);
        const idsA2 = resRouteA2.body.scenarios.map((s: any) => s.id);

        // Every scenario in Route A has routeId = routeAId
        for (const s of resRouteA.body.scenarios) {
          expect(s.routeId).toBe(routeAId);
        }

        // Every scenario in Route A2 has routeId = routeA2Id
        for (const s of resRouteA2.body.scenarios) {
          expect(s.routeId).toBe(routeA2Id);
        }

        // Sets of scenario IDs are completely disjoint
        const intersection = idsA.filter((id: string) => idsA2.includes(id));
        expect(intersection).toEqual([]);
      });
    });

    describe("Read-Only Guarantee and No Database Mutations", () => {
      it("does not mutate timestamps or row counts on GET /scenarios", async () => {
        // Capture scenario state before request
        const [scBefore] = await connection.db
          .select({
            id: scenarios.id,
            updatedAt: scenarios.updatedAt,
          })
          .from(scenarios)
          .where(eq(scenarios.routeId, routeAId));

        const [routeBefore] = await connection.db
          .select({
            id: routes.id,
            updatedAt: routes.updatedAt,
          })
          .from(routes)
          .where(eq(routes.id, routeAId));

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        // Verify timestamps did not advance
        const [scAfter] = await connection.db
          .select({
            id: scenarios.id,
            updatedAt: scenarios.updatedAt,
          })
          .from(scenarios)
          .where(eq(scenarios.routeId, routeAId));

        const [routeAfter] = await connection.db
          .select({
            id: routes.id,
            updatedAt: routes.updatedAt,
          })
          .from(routes)
          .where(eq(routes.id, routeAId));

        expect(scAfter.updatedAt.getTime()).toBe(scBefore.updatedAt.getTime());
        expect(routeAfter.updatedAt.getTime()).toBe(routeBefore.updatedAt.getTime());
      });

      it("captures all scenario and condition records before and asserts all database values and row counts remain unchanged", async () => {
        // Dedicated route with multiple scenarios and conditions
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/read-only-full-check" });
        expect(routeRes.status).toBe(201);
        const roRouteId = routeRes.body.route.id;

        // Insert a conditional scenario
        const [roSc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: roRouteId,
            name: "ro-scenario",
            isDefault: false,
            priority: 300,
            statusCode: 200,
            responseBody: JSON.stringify({ ok: true }),
            responseHeaders: { "x-ro": "val" },
            delayMs: 15,
            failureType: null,
          })
          .returning();

        // Insert condition for the scenario
        await connection.db.insert(scenarioConditions).values({
          scenarioId: roSc.id,
          source: "header",
          property: "x-ro-check",
          operator: "exists",
          value: null,
        });

        // 1. Capture complete scenario records before request
        const scenariosBefore = await connection.db
          .select({
            id: scenarios.id,
            routeId: scenarios.routeId,
            name: scenarios.name,
            isDefault: scenarios.isDefault,
            priority: scenarios.priority,
            statusCode: scenarios.statusCode,
            responseBody: scenarios.responseBody,
            responseHeaders: scenarios.responseHeaders,
            delayMs: scenarios.delayMs,
            failureType: scenarios.failureType,
            createdAt: scenarios.createdAt,
            updatedAt: scenarios.updatedAt,
          })
          .from(scenarios)
          .where(eq(scenarios.routeId, roRouteId))
          .orderBy(asc(scenarios.id));

        const scIds = scenariosBefore.map((s) => s.id);

        // 2. Capture complete condition records before request
        const conditionsBefore = await connection.db
          .select({
            id: scenarioConditions.id,
            scenarioId: scenarioConditions.scenarioId,
            source: scenarioConditions.source,
            property: scenarioConditions.property,
            operator: scenarioConditions.operator,
            value: scenarioConditions.value,
            createdAt: scenarioConditions.createdAt,
          })
          .from(scenarioConditions)
          .where(inArray(scenarioConditions.scenarioId, scIds))
          .orderBy(asc(scenarioConditions.id));

        // 3. Capture route record before request
        const [routeBefore] = await connection.db
          .select({
            id: routes.id,
            endpointId: routes.endpointId,
            method: routes.method,
            path: routes.path,
            isEnabled: routes.isEnabled,
            createdAt: routes.createdAt,
            updatedAt: routes.updatedAt,
          })
          .from(routes)
          .where(eq(routes.id, roRouteId));

        expect(scenariosBefore).toHaveLength(2); // default + roSc
        expect(conditionsBefore).toHaveLength(1);

        // Execute GET listing request
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${roRouteId}/scenarios`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        // 4. Retrieve complete scenario records afterward
        const scenariosAfter = await connection.db
          .select({
            id: scenarios.id,
            routeId: scenarios.routeId,
            name: scenarios.name,
            isDefault: scenarios.isDefault,
            priority: scenarios.priority,
            statusCode: scenarios.statusCode,
            responseBody: scenarios.responseBody,
            responseHeaders: scenarios.responseHeaders,
            delayMs: scenarios.delayMs,
            failureType: scenarios.failureType,
            createdAt: scenarios.createdAt,
            updatedAt: scenarios.updatedAt,
          })
          .from(scenarios)
          .where(eq(scenarios.routeId, roRouteId))
          .orderBy(asc(scenarios.id));

        // 5. Retrieve complete condition records afterward
        const conditionsAfter = await connection.db
          .select({
            id: scenarioConditions.id,
            scenarioId: scenarioConditions.scenarioId,
            source: scenarioConditions.source,
            property: scenarioConditions.property,
            operator: scenarioConditions.operator,
            value: scenarioConditions.value,
            createdAt: scenarioConditions.createdAt,
          })
          .from(scenarioConditions)
          .where(inArray(scenarioConditions.scenarioId, scIds))
          .orderBy(asc(scenarioConditions.id));

        // 6. Retrieve route record afterward
        const [routeAfter] = await connection.db
          .select({
            id: routes.id,
            endpointId: routes.endpointId,
            method: routes.method,
            path: routes.path,
            isEnabled: routes.isEnabled,
            createdAt: routes.createdAt,
            updatedAt: routes.updatedAt,
          })
          .from(routes)
          .where(eq(routes.id, roRouteId));

        // Assert row counts
        expect(scenariosAfter).toHaveLength(scenariosBefore.length);
        expect(conditionsAfter).toHaveLength(conditionsBefore.length);

        // Assert all database values on scenarios remain unchanged
        expect(scenariosAfter).toEqual(scenariosBefore);

        // Assert all database values on conditions remain unchanged
        expect(conditionsAfter).toEqual(conditionsBefore);

        // Assert route record remains unchanged
        expect(routeAfter).toEqual(routeBefore);
      });
    });
  },
);
