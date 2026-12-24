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
  requestHistory,
  routes,
  scenarioConditions,
  scenarios,
  user,
} from "../db/schema.js";
import {
  createConditionSchema,
  createScenarioSchema,
  jsonValueSchema,
  inspectJsonValue,
  responseHeadersSchema,
  updateScenarioSchema,
  type UpdateScenarioInput,
  MAX_CONDITION_VALUE_BYTES,
  MAX_AGGREGATE_CONDITION_BYTES,
  MAX_CONDITION_NESTING_DEPTH,
  MAX_CONDITION_NODES,
  MAX_RESPONSE_HEADERS_COUNT,
  MAX_HEADER_NAME_BYTES,
  MAX_HEADER_VALUE_BYTES,
  MAX_AGGREGATE_HEADER_BYTES,
} from "./scenarios.schema.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

interface ClientWithProcessId {
  processID: number;
}

function getClientProcessId(client: unknown): number {
  return (client as ClientWithProcessId).processID;
}

interface LockWaitInfo {
  pid: number;
  waitEventType: string | null;
  waitEvent: string | null;
  blockingPids: number[] | null;
  query: string | null;
}

async function waitForLockWaiters({
  observer,
  blockingPid,
  expectedCount = 1,
  expectedQueryPattern,
  timeoutMs = 5000,
  pollIntervalMs = 10,
}: {
  observer: { query: (text: string, params: unknown[]) => Promise<{ rows: any[] }> };
  blockingPid: number;
  expectedCount?: number;
  expectedQueryPattern?: RegExp;
  timeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<LockWaitInfo[]> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const res = await observer.query(
      `
      WITH RECURSIVE lock_tree AS (
        SELECT
          pid,
          wait_event_type AS "waitEventType",
          wait_event AS "waitEvent",
          pg_blocking_pids(pid) AS "blockingPids",
          query
        FROM pg_stat_activity
        WHERE $1 = ANY(pg_blocking_pids(pid))
          AND wait_event_type = 'Lock'

        UNION

        SELECT
          a.pid,
          a.wait_event_type AS "waitEventType",
          a.wait_event AS "waitEvent",
          pg_blocking_pids(a.pid) AS "blockingPids",
          a.query
        FROM pg_stat_activity a
        JOIN lock_tree t ON t.pid = ANY(pg_blocking_pids(a.pid))
        WHERE a.wait_event_type = 'Lock'
      )
      SELECT
        pid,
        "waitEventType",
        "waitEvent",
        "blockingPids",
        query
      FROM lock_tree
      `,
      [blockingPid],
    );

    let matching = res.rows as LockWaitInfo[];
    if (expectedQueryPattern) {
      matching = matching.filter((row) =>
        expectedQueryPattern.test(row.query ?? ""),
      );
    }

    if (matching.length >= expectedCount) {
      return matching;
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `Timed out waiting for ${expectedCount} lock waiter(s) in lock tree rooted at PID ${blockingPid} after ${timeoutMs}ms`,
  );
}

async function waitForLockBlocker(options: {
  observer: { query: (text: string, params: unknown[]) => Promise<{ rows: any[] }> };
  blockingPid: number;
  expectedQueryPattern?: RegExp;
  timeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<LockWaitInfo> {
  const waiters = await waitForLockWaiters({ ...options, expectedCount: 1 });
  return waiters[0];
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
      projectAId = projARes.body.project.id;

      // Create Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.endpoint.id;

      // Create Endpoint A2 under Project A
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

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
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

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
          message: "Resource not found",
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
          message: "Resource not found",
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
          message: "Resource not found",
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
          message: "Resource not found",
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
          message: "Resource not found",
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
          message: "Resource not found",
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
        expect(defaultScenario.responseBody).toBe(
          JSON.stringify(
            {
              ok: true,
              message: "Mock endpoint is ready",
              data: {
                id: 1,
                name: "Example resource",
              },
            },
            null,
            2,
          ),
        );
        expect(defaultScenario.responseHeaders).toEqual({
          "Content-Type": "application/json",
        });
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

describeWithDatabase(
  "Scenario Creation Endpoint (POST /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios)",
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
        secret: "test-auth-secret-for-scenarios-creation-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `sc-create-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
        .send({ name: "Project Alpha Create" });
      expect(projARes.status).toBe(201);
      projectAId = projARes.body.project.id;

      // Create Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2 Create" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.endpoint.id;

      // Create Endpoint A2 under Project A
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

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
      const userBEmail = `sc-create-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
        .send({ name: "Project Beta Create" });
      expect(projBRes.status).toBe(201);
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Create Route B under Endpoint B
      const routeBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/beta" });
      expect(routeBRes.status).toBe(201);
      routeBId = routeBRes.body.route.id;
    });

    afterAll(async () => {
      await connection?.pool?.end();
    });

    describe("Authentication and Ownership Isolation", () => {
      it("rejects unauthenticated request with HTTP 401", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .send({
            name: "unauth-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid session cookie with HTTP 401", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", "better-auth.session_token=invalid-fake-token-value")
          .send({
            name: "invalid-cookie-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid projectId format with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/not-a-uuid/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid project ID format");
      });

      it("rejects invalid endpointId format with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/not-a-uuid/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid endpoint ID format");
      });

      it("rejects invalid routeId format with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/not-a-uuid/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid route ID format");
      });

      it("returns generic 404 for nonexistent projectId", async () => {
        const fakeProjectId = crypto.randomUUID();
        const res = await request(app)
          .post(`/api/projects/${fakeProjectId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for foreign-owned project (User B's project accessed by User A)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent endpointId", async () => {
        const fakeEndpointId = crypto.randomUUID();
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${fakeEndpointId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 when endpoint belongs to a different project (mismatch)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectA2Id}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent routeId", async () => {
        const fakeRouteId = crypto.randomUUID();
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${fakeRouteId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 when route belongs to a different endpoint (mismatch)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA3Id}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "test-scenario",
            priority: 10,
            conditions: [
              { source: "header", property: "x-token", operator: "exists" },
            ],
          });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });
    });

    describe("Valid Creation, Field Projections, and Defaults", () => {
      it("creates a scenario with minimal payload and applies approved defaults", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "minimal-scenario",
            priority: 50,
            conditions: [
              {
                source: "header",
                property: "x-user-type",
                operator: "equals",
                value: "vip",
              },
            ],
          });

        expect(res.status).toBe(201);
        expect(res.body).toHaveProperty("scenario");
        const scenario = res.body.scenario;

        // Approved defaults
        expect(scenario.name).toBe("minimal-scenario");
        expect(scenario.priority).toBe(50);
        expect(scenario.statusCode).toBe(200);
        expect(scenario.delayMs).toBe(0);
        expect(scenario.responseBody).toBeNull();
        expect(scenario.responseHeaders).toBeNull();
        expect(scenario.failureType).toBeNull();
        expect(scenario.isDefault).toBe(false);
        expect(scenario.routeId).toBe(routeAId);
        expect(typeof scenario.id).toBe("string");
        expect(typeof scenario.createdAt).toBe("string");
        expect(typeof scenario.updatedAt).toBe("string");

        // Conditions projection
        expect(Array.isArray(scenario.conditions)).toBe(true);
        expect(scenario.conditions).toHaveLength(1);
        const cond = scenario.conditions[0];
        expect(cond.scenarioId).toBe(scenario.id);
        expect(cond.source).toBe("header");
        expect(cond.property).toBe("x-user-type");
        expect(cond.operator).toBe("equals");
        expect(cond.value).toBe("vip");
        expect(typeof cond.id).toBe("string");
        expect(typeof cond.createdAt).toBe("string");
      });

      it("creates a complete scenario with headers, body, delay, failureType, and multiple conditions", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "premium-user",
            priority: 10,
            statusCode: 200,
            responseBody: "{\"message\":\"Premium access\"}",
            responseHeaders: {
              "content-type": "application/json",
              "x-custom-header": "test-val",
            },
            delayMs: 150,
            failureType: null,
            conditions: [
              {
                source: "header",
                property: "x-tier",
                operator: "equals",
                value: "premium",
              },
              {
                source: "query",
                property: "active",
                operator: "equals",
                value: true,
              },
            ],
          });

        expect(res.status).toBe(201);
        const scenario = res.body.scenario;

        expect(scenario.name).toBe("premium-user");
        expect(scenario.priority).toBe(10);
        expect(scenario.statusCode).toBe(200);
        expect(scenario.responseBody).toBe("{\"message\":\"Premium access\"}");
        expect(scenario.responseHeaders).toEqual({
          "content-type": "application/json",
          "x-custom-header": "test-val",
        });
        expect(scenario.delayMs).toBe(150);
        expect(scenario.failureType).toBeNull();
        expect(scenario.isDefault).toBe(false);
        expect(scenario.conditions).toHaveLength(2);
      });

      it("verifies exact scenario projection: 12 fields without leaking internal or extraneous columns", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "projection-test-scenario",
            priority: 99,
            conditions: [
              { source: "query", property: "search", operator: "exists" },
            ],
          });

        expect(res.status).toBe(201);
        const scenario = res.body.scenario;
        const scenarioKeys = Object.keys(scenario).sort();

        const expectedScenarioKeys = [
          "conditions",
          "createdAt",
          "delayMs",
          "failureType",
          "id",
          "isDefault",
          "name",
          "priority",
          "responseBody",
          "responseHeaders",
          "routeId",
          "statusCode",
          "updatedAt",
        ].sort();

        expect(scenarioKeys).toEqual(expectedScenarioKeys);
      });

      it("verifies exact condition projection: 7 fields without leaking internal or extraneous columns", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "condition-projection-scenario",
            priority: 101,
            conditions: [
              { source: "body", property: "role", operator: "equals", value: "admin" },
            ],
          });

        expect(res.status).toBe(201);
        const condition = res.body.scenario.conditions[0];
        const conditionKeys = Object.keys(condition).sort();

        const expectedConditionKeys = [
          "createdAt",
          "id",
          "operator",
          "property",
          "scenarioId",
          "source",
          "value",
        ].sort();

        expect(conditionKeys).toEqual(expectedConditionKeys);
      });
    });

    describe("Input Validation and Error Handling (HTTP 400)", () => {
      it("rejects missing required fields (name, priority, conditions)", async () => {
        // Missing name
        const noNameRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            priority: 10,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(noNameRes.status).toBe(400);

        // Missing priority
        const noPriorityRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "missing-priority",
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(noPriorityRes.status).toBe(400);

        // Missing conditions
        const noCondRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "missing-conditions",
            priority: 10,
          });
        expect(noCondRes.status).toBe(400);
      });

      it("rejects unknown scenario properties (e.g. isDefault, id, unknownField)", async () => {
        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "unknown-is-default",
            priority: 10,
            isDefault: true,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res1.status).toBe(400);

        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "unknown-id",
            priority: 10,
            id: crypto.randomUUID(),
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res2.status).toBe(400);

        const res3 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "unknown-extra",
            priority: 10,
            extraProperty: "malicious",
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res3.status).toBe(400);
      });

      it("rejects unknown condition properties", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "unknown-condition-prop",
            priority: 10,
            conditions: [
              {
                source: "header",
                property: "x",
                operator: "exists",
                unexpectedField: true,
              },
            ],
          });
        expect(res.status).toBe(400);
      });

      it("rejects empty or whitespace-only scenario names", async () => {
        const emptyRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "",
            priority: 10,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(emptyRes.status).toBe(400);

        const wsRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "    ",
            priority: 10,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(wsRes.status).toBe(400);
      });

      it("rejects oversized scenario name (> 100 characters)", async () => {
        const oversizedName = "a".repeat(101);
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: oversizedName,
            priority: 10,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res.status).toBe(400);
      });

      it("rejects priority below 1, above 1000, or fractional", async () => {
        const pZero = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "p-zero",
            priority: 0,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(pZero.status).toBe(400);

        const pNeg = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "p-neg",
            priority: -1,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(pNeg.status).toBe(400);

        const pOver = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "p-over",
            priority: 1001,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(pOver.status).toBe(400);

        const pFloat = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "p-float",
            priority: 10.5,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(pFloat.status).toBe(400);
      });

      it("rejects status codes below 200 or above 599", async () => {
        const lowStatus = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "low-status",
            priority: 10,
            statusCode: 199,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(lowStatus.status).toBe(400);

        const highStatus = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "high-status",
            priority: 10,
            statusCode: 600,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(highStatus.status).toBe(400);
      });

      it("rejects non-null responseBody for status codes 204, 205, and 304, and accepts null body", async () => {
        for (const code of [204, 205, 304]) {
          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: `bodyless-err-${code}`,
              priority: 10,
              statusCode: code,
              responseBody: "not empty",
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res.status).toBe(400);
        }

        // Accepts 204 with null body (explicit or defaulted)
        const valid204 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "valid-204-scenario",
            priority: 10,
            statusCode: 204,
            responseBody: null,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(valid204.status).toBe(201);
        expect(valid204.body.scenario.statusCode).toBe(204);
        expect(valid204.body.scenario.responseBody).toBeNull();
      });

      it("accepts scenario creation payload with exactly 1 MiB UTF-8 response body", async () => {
        const exactly1MbBody = "a".repeat(1024 * 1024);
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "exact-1mb-body-scenario",
            priority: 15,
            responseBody: exactly1MbBody,
            conditions: [{ source: "header", property: "x-size", operator: "exists" }],
          });
        expect(res.status).toBe(201);
        expect(res.body.scenario.responseBody?.length).toBe(1024 * 1024);
      });

      it("accepts scenario creation payload with exactly 1 MiB UTF-8 response body containing heavily escaped control characters (~6.3 MiB JSON request)", async () => {
        // \u0001 is 1 byte in UTF-8, but serializes to 6 ASCII bytes (\u0001) in JSON.
        // 1 MiB of \u0001 characters results in a raw JSON string > 6.29 MiB.
        const escapedControlCharsBody = "\u0001".repeat(1024 * 1024);
        expect(Buffer.byteLength(escapedControlCharsBody, "utf8")).toBe(1024 * 1024);

        const rawJsonPayload = JSON.stringify({
          name: "escaped-ctrl-scenario",
          priority: 16,
          responseBody: escapedControlCharsBody,
          conditions: [{ source: "header", property: "x-ctrl", operator: "exists" }],
        });
        expect(Buffer.byteLength(rawJsonPayload, "utf8")).toBeGreaterThan(6 * 1024 * 1024);

        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .set("Content-Type", "application/json")
          .send(rawJsonPayload);

        expect(res.status).toBe(201);
        expect(res.body.scenario.responseBody?.length).toBe(1024 * 1024);
        expect(Buffer.byteLength(res.body.scenario.responseBody ?? "", "utf8")).toBe(1024 * 1024);
      });

      it("rejects response body exceeding 1 MiB UTF-8 byte length with HTTP 400 schema validation error", async () => {
        // 1 MiB + 1 byte
        const oversizedBody = "x".repeat(1024 * 1024 + 1);
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "oversized-body-scenario",
            priority: 10,
            responseBody: oversizedBody,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/1 MiB/i);
      });

      it("rejects scenario creation HTTP payload exceeding 8 MiB parser limit with HTTP 413", async () => {
        const oversizedRawJson = JSON.stringify({
          name: "huge-payload-scenario",
          priority: 10,
          responseBody: "x".repeat(Math.floor(8.5 * 1024 * 1024)),
          conditions: [{ source: "header", property: "x", operator: "exists" }],
        });
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .set("Content-Type", "application/json")
          .send(oversizedRawJson);
        expect(res.status).toBe(413);
        expect(res.body).toEqual({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        });
      });

      it("rejects unrelated management route HTTP payload exceeding 1 MiB with HTTP 413", async () => {
        const oversizedProjectJson = JSON.stringify({
          name: "x".repeat(1024 * 1024 + 500),
        });
        const res = await request(app)
          .post("/api/projects")
          .set("Cookie", userACookie)
          .set("Content-Type", "application/json")
          .send(oversizedProjectJson);
        expect(res.status).toBe(413);
        expect(res.body).toEqual({
          error: "Payload Too Large",
          message: "Request payload exceeds size limit",
        });
      });

      it("rejects invalid response headers (non-string values)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "invalid-headers-types",
            priority: 10,
            responseHeaders: {
              "x-num": 123 as any,
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res.status).toBe(400);
      });

      it("rejects invalid HTTP header names (spaces, colons, invalid tokens)", async () => {
        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "invalid-header-space",
            priority: 10,
            responseHeaders: {
              "Invalid Header Name": "value",
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res1.status).toBe(400);

        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "invalid-header-colon",
            priority: 10,
            responseHeaders: {
              "Header:Name": "value",
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res2.status).toBe(400);
      });

      it("rejects CR or LF characters in HTTP header values", async () => {
        const resCR = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "header-cr-scenario",
            priority: 10,
            responseHeaders: {
              "x-injected": "val\rinjection",
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(resCR.status).toBe(400);

        const resLF = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "header-lf-scenario",
            priority: 10,
            responseHeaders: {
              "x-injected": "val\ninjection",
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(resLF.status).toBe(400);

        const resCRLF = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "header-crlf-scenario",
            priority: 10,
            responseHeaders: {
              "x-injected": "val\r\ninjection",
            },
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(resCRLF.status).toBe(400);
      });

      it("rejects delayMs outside 0 to 30000", async () => {
        const negDelay = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "neg-delay",
            priority: 10,
            delayMs: -1,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(negDelay.status).toBe(400);

        const overDelay = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "over-delay",
            priority: 10,
            delayMs: 30001,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(overDelay.status).toBe(400);
      });

      it("rejects invalid failure types", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "invalid-failure",
            priority: 10,
            failureType: "unknown_failure" as any,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });
        expect(res.status).toBe(400);
      });

      it("rejects empty conditions array or exceeding 20 conditions", async () => {
        const emptyCondRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "empty-conditions",
            priority: 10,
            conditions: [],
          });
        expect(emptyCondRes.status).toBe(400);

        const overCondRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "over-conditions",
            priority: 10,
            conditions: Array.from({ length: 21 }, (_, i) => ({
              source: "query",
              property: `param_${i}`,
              operator: "exists",
            })),
          });
        expect(overCondRes.status).toBe(400);
      });

      it("rejects invalid condition sources and operators", async () => {
        const badSource = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "bad-source",
            priority: 10,
            conditions: [{ source: "cookies" as any, property: "x", operator: "exists" }],
          });
        expect(badSource.status).toBe(400);

        const badOperator = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "bad-operator",
            priority: 10,
            conditions: [{ source: "query", property: "x", operator: "contains" as any }],
          });
        expect(badOperator.status).toBe(400);
      });

      it("rejects missing value for operator 'equals' and 'not_equals'", async () => {
        const noValEquals = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "no-val-equals",
            priority: 10,
            conditions: [{ source: "query", property: "id", operator: "equals" }],
          });
        expect(noValEquals.status).toBe(400);
        expect(noValEquals.body.message).toMatch(/value is required/i);

        const noValNotEquals = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "no-val-not-equals",
            priority: 10,
            conditions: [{ source: "query", property: "id", operator: "not_equals" }],
          });
        expect(noValNotEquals.status).toBe(400);
        expect(noValNotEquals.body.message).toMatch(/value is required/i);
      });

      it("accepts omitted or null value for 'exists' and 'not_exists', but rejects non-null value", async () => {
        // Omitted value for exists -> OK
        const omittedValRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "omitted-val-exists",
            priority: 10,
            conditions: [{ source: "query", property: "q", operator: "exists" }],
          });
        expect(omittedValRes.status).toBe(201);

        // Explicit null value for not_exists -> OK
        const explicitNullRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "explicit-null-not-exists",
            priority: 11,
            conditions: [{ source: "query", property: "q2", operator: "not_exists", value: null }],
          });
        expect(explicitNullRes.status).toBe(201);

        // Non-null value for exists -> 400
        const badExistsVal = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "bad-exists-val",
            priority: 12,
            conditions: [{ source: "query", property: "q", operator: "exists", value: "unexpected" }],
          });
        expect(badExistsVal.status).toBe(400);

        // Non-null value for not_exists -> 400
        const badNotExistsVal = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "bad-not-exists-val",
            priority: 13,
            conditions: [{ source: "query", property: "q", operator: "not_exists", value: 123 }],
          });
        expect(badNotExistsVal.status).toBe(400);
      });
    });

    describe("JSON Value Semantics and Storage", () => {
      it("preserves and retrieves string, number, boolean, nested object, array, and JSON null", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "json-types-scenario",
            priority: 200,
            conditions: [
              { source: "body", property: "str_val", operator: "equals", value: "hello world" },
              { source: "body", property: "num_val", operator: "equals", value: 42.5 },
              { source: "body", property: "bool_val", operator: "equals", value: true },
              { source: "body", property: "arr_val", operator: "equals", value: [1, "two", false] },
              { source: "body", property: "obj_val", operator: "equals", value: { role: "admin", level: 3 } },
              { source: "body", property: "null_val", operator: "equals", value: null },
            ],
          });

        expect(res.status).toBe(201);
        const conds = res.body.scenario.conditions;
        expect(conds).toHaveLength(6);

        const strCond = conds.find((c: any) => c.property === "str_val");
        expect(strCond.value).toBe("hello world");

        const numCond = conds.find((c: any) => c.property === "num_val");
        expect(numCond.value).toBe(42.5);

        const boolCond = conds.find((c: any) => c.property === "bool_val");
        expect(boolCond.value).toBe(true);

        const arrCond = conds.find((c: any) => c.property === "arr_val");
        expect(arrCond.value).toEqual([1, "two", false]);

        const objCond = conds.find((c: any) => c.property === "obj_val");
        expect(objCond.value).toEqual({ role: "admin", level: 3 });

        const nullCond = conds.find((c: any) => c.property === "null_val");
        expect(nullCond.value).toBeNull();
      });

      it("verifies JSON null is stored distinctly in PostgreSQL as 'null'::jsonb and exists stores SQL NULL", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "distinct-nulls-scenario",
            priority: 205,
            conditions: [
              { source: "body", property: "json_null_field", operator: "equals", value: null },
              { source: "header", property: "sql_null_field", operator: "exists" },
            ],
          });

        expect(res.status).toBe(201);
        const scenarioId = res.body.scenario.id;

        const [jsonNullDb] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            isJsonNull: sql<boolean>`${scenarioConditions.value} = 'null'::jsonb`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, scenarioId),
              eq(scenarioConditions.property, "json_null_field"),
            ),
          );

        const [sqlNullDb] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            isJsonNull: sql<boolean>`${scenarioConditions.value} = 'null'::jsonb`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, scenarioId),
              eq(scenarioConditions.property, "sql_null_field"),
            ),
          );

        // JSON null: PostgreSQL has a non-null JSONB datum with jsonb_typeof = 'null'
        expect(jsonNullDb.isSqlNull).toBe(false);
        expect(jsonNullDb.isJsonNull).toBe(true);
        expect(jsonNullDb.jsonbType).toBe("null");

        // SQL NULL: PostgreSQL has an empty column (isSqlNull = true)
        expect(sqlNullDb.isSqlNull).toBe(true);
        expect(sqlNullDb.isJsonNull).toBeNull();
        expect(sqlNullDb.jsonbType).toBeNull();
      });

      it("rejects non-finite numbers (Infinity, -Infinity, NaN) in condition values, including nested structures", async () => {
        // Direct schema validation rejects non-finite numbers at root and nested levels
        expect(
          createConditionSchema.safeParse({
            source: "body",
            property: "score",
            operator: "equals",
            value: Infinity,
          }).success,
        ).toBe(false);

        expect(
          createConditionSchema.safeParse({
            source: "body",
            property: "score",
            operator: "equals",
            value: -Infinity,
          }).success,
        ).toBe(false);

        expect(
          createConditionSchema.safeParse({
            source: "body",
            property: "score",
            operator: "equals",
            value: NaN,
          }).success,
        ).toBe(false);

        expect(
          jsonValueSchema.safeParse([1, [2, Infinity]]).success,
        ).toBe(false);

        expect(
          jsonValueSchema.safeParse({ level: { val: NaN } }).success,
        ).toBe(false);

        // Entire scenario schema rejects non-finite values
        expect(
          createScenarioSchema.safeParse({
            name: "inf-scenario",
            priority: 10,
            conditions: [
              { source: "body", property: "x", operator: "equals", value: Infinity },
            ],
          }).success,
        ).toBe(false);

        // Over HTTP: raw JSON containing non-finite literals (Infinity, NaN) is rejected as invalid JSON syntax
        const rawInfRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .set("Content-Type", "application/json")
          .send('{"name":"raw-inf","priority":10,"conditions":[{"source":"body","property":"x","operator":"equals","value":Infinity}]}');
        expect(rawInfRes.status).toBe(400);
        expect(rawInfRes.body).toEqual({
          error: "Bad Request",
          message: "Invalid JSON payload",
        });

        const rawNaNRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .set("Content-Type", "application/json")
          .send('{"name":"raw-nan","priority":10,"conditions":[{"source":"body","property":"x","operator":"equals","value":NaN}]}');
        expect(rawNaNRes.status).toBe(400);
        expect(rawNaNRes.body).toEqual({
          error: "Bad Request",
          message: "Invalid JSON payload",
        });
      });

      it("accepts valid finite numbers (zero, negative float, integer, exponential notation)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "finite-numbers-scenario",
            priority: 215,
            conditions: [
              { source: "body", property: "zero", operator: "equals", value: 0 },
              { source: "body", property: "neg_float", operator: "equals", value: -123.456 },
              { source: "body", property: "integer", operator: "equals", value: 1000000 },
              { source: "body", property: "sci_not", operator: "equals", value: 1e5 },
            ],
          });
        expect(res.status).toBe(201);
        const conds = res.body.scenario.conditions;
        expect(conds.find((c: any) => c.property === "zero")?.value).toBe(0);
        expect(conds.find((c: any) => c.property === "neg_float")?.value).toBe(-123.456);
        expect(conds.find((c: any) => c.property === "integer")?.value).toBe(1000000);
        expect(conds.find((c: any) => c.property === "sci_not")?.value).toBe(100000);
      });
    });

    describe("Database Constraints and Business Rules", () => {
      it("rejects duplicate scenario name on the same route with HTTP 409", async () => {
        const uniqueName = `dup-name-${Date.now()}`;
        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: uniqueName,
            priority: 300,
            conditions: [{ source: "query", property: "x", operator: "exists" }],
          });
        expect(res1.status).toBe(201);

        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: uniqueName,
            priority: 301,
            conditions: [{ source: "query", property: "x", operator: "exists" }],
          });

        expect(res2.status).toBe(409);
        expect(res2.body).toEqual({
          error: "Conflict",
          message: "Scenario name already exists on this route",
        });
      });

      it("permits identical scenario name on a different route (route-scoped uniqueness)", async () => {
        const sharedName = `shared-route-name-${Date.now()}`;

        // Create on Route A
        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: sharedName,
            priority: 310,
            conditions: [{ source: "query", property: "x", operator: "exists" }],
          });
        expect(res1.status).toBe(201);

        // Create on Sibling Route A2 under the same endpoint
        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA2Id}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: sharedName,
            priority: 310,
            conditions: [{ source: "query", property: "x", operator: "exists" }],
          });
        expect(res2.status).toBe(201);
      });

      it("permits duplicate priorities on the same route", async () => {
        const priorityVal = 320;
        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: `same-prio-1-${Date.now()}`,
            priority: priorityVal,
            conditions: [{ source: "query", property: "p1", operator: "exists" }],
          });
        expect(res1.status).toBe(201);

        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: `same-prio-2-${Date.now()}`,
            priority: priorityVal,
            conditions: [{ source: "query", property: "p2", operator: "exists" }],
          });
        expect(res2.status).toBe(201);
      });

      it("counts default scenario toward the 20-scenario limit and rejects 21st scenario with HTTP 409", async () => {
        // Create a dedicated route (starts with 1 default scenario "success")
        const newRouteRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: `/limit-test-${Date.now()}` });
        expect(newRouteRes.status).toBe(201);
        const limitRouteId = newRouteRes.body.route.id;

        // Insert 19 conditional scenarios (total = 1 default + 19 conditional = 20 scenarios)
        for (let i = 1; i <= 19; i++) {
          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: `limit-scenario-${i}`,
              priority: i,
              conditions: [{ source: "query", property: `p_${i}`, operator: "exists" }],
            });
          expect(res.status).toBe(201);
        }

        // Attempting to create the 21st scenario must be rejected with HTTP 409
        const res21 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitRouteId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "limit-scenario-21",
            priority: 21,
            conditions: [{ source: "query", property: "overflow", operator: "exists" }],
          });

        expect(res21.status).toBe(409);
        expect(res21.body).toEqual({
          error: "Conflict",
          message: "Route has reached the maximum of 20 scenarios",
        });

        // Verify PostgreSQL row count remains exactly 20
        const totalScenarios = await connection.db
          .select({ count: sql<number>`count(*)::int` })
          .from(scenarios)
          .where(eq(scenarios.routeId, limitRouteId));
        expect(totalScenarios[0].count).toBe(20);
      });

      it("rolls back scenario creation atomically if condition insertion fails", async () => {
        const uniqueRollbackScenarioName = `rollback-scenario-${Date.now()}`;

        // Create a spied DB where condition insertion throws
        const spiedDb = new Proxy(connection.db, {
          get(target, prop) {
            if (prop === "transaction") {
              return async (callback: any) => {
                return (target as any).transaction(async (tx: any) => {
                  const spiedTx = new Proxy(tx, {
                    get(t, p) {
                      if (p === "insert") {
                        const originalInsert = (t as any).insert.bind(t);
                        return (table: any) => {
                          if (table === scenarioConditions) {
                            throw new Error("Simulated condition insert failure");
                          }
                          return originalInsert(table);
                        };
                      }
                      return (t as any)[p];
                    },
                  });
                  return callback(spiedTx);
                });
              };
            }
            return (target as any)[prop];
          },
        });

        const failingApp = createApp({ auth, db: spiedDb });

        const res = await request(failingApp)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: uniqueRollbackScenarioName,
            priority: 400,
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });

        expect(res.status).toBe(500);

        // Verify that the scenario was NOT persisted in PostgreSQL
        const foundScenarios = await connection.db
          .select()
          .from(scenarios)
          .where(
            and(
              eq(scenarios.routeId, routeAId),
              eq(scenarios.name, uniqueRollbackScenarioName),
            ),
          );

        expect(foundScenarios.length).toBe(0);
      });

      it("leaves no partial scenario or condition records when validation fails", async () => {
        const invalidName = `invalid-test-${Date.now()}`;
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: invalidName,
            priority: 500,
            statusCode: 204,
            responseBody: "should-fail",
            conditions: [{ source: "header", property: "x", operator: "exists" }],
          });

        expect(res.status).toBe(400);

        const found = await connection.db
          .select()
          .from(scenarios)
          .where(
            and(
              eq(scenarios.routeId, routeAId),
              eq(scenarios.name, invalidName),
            ),
          );

        expect(found.length).toBe(0);
      });
    });

    describe("Deterministic Concurrency and Locking", () => {
      it("synchronizes two concurrent scenario creations on a route with 19 scenarios: exactly one 201, exactly one 409, final count 20", async () => {
        // 1. Create a dedicated route (has 1 default scenario)
        const dedicatedRouteRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: `/concurrent-limit-${Date.now()}` });
        expect(dedicatedRouteRes.status).toBe(201);
        const concRouteId = dedicatedRouteRes.body.route.id;

        // 2. Add 18 conditional scenarios directly in batch to reach 19 total scenarios
        const scenarioRows = Array.from({ length: 18 }, (_, i) => ({
          routeId: concRouteId,
          name: `preloaded-sc-${i + 1}`,
          isDefault: false,
          priority: (i + 1) * 10,
          statusCode: 200,
        }));
        const insertedScenarios = await connection.db
          .insert(scenarios)
          .values(scenarioRows)
          .returning();

        const conditionRows = insertedScenarios.map((sc, i) => ({
          scenarioId: sc.id,
          source: "query" as const,
          property: `p_${i + 1}`,
          operator: "exists" as const,
          value: null,
        }));
        await connection.db.insert(scenarioConditions).values(conditionRows);

        // Verify starting count is exactly 19
        const [initialCount] = await connection.db
          .select({ count: sql<number>`count(*)::int` })
          .from(scenarios)
          .where(eq(scenarios.routeId, concRouteId));
        expect(initialCount.count).toBe(19);

        // 3. Acquire a manual route lock in a transaction to hold both incoming requests
        const lockClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let req1Promise: Promise<request.Response> | null = null;
        let req2Promise: Promise<request.Response> | null = null;

        try {
          await lockClient.query("BEGIN");
          await lockClient.query(
            `SELECT id FROM routes WHERE id = $1 FOR UPDATE`,
            [concRouteId],
          );

          // Dispatch Request 1 (trigger request execution with .then)
          req1Promise = request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${concRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "concurrent-sc-1",
              priority: 700,
              conditions: [{ source: "header", property: "x-conc-1", operator: "exists" }],
            })
            .then((res) => res);

          // Dispatch Request 2 (trigger request execution with .then)
          req2Promise = request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${concRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "concurrent-sc-2",
              priority: 701,
              conditions: [{ source: "header", property: "x-conc-2", operator: "exists" }],
            })
            .then((res) => res);

          // Explicitly establish that BOTH requests have reached the database lock wait
          // in the lock tree rooted at lockClient before releasing the manual lock
          const waiters = await waitForLockWaiters({
            observer,
            blockingPid: getClientProcessId(lockClient),
            expectedCount: 2,
            expectedQueryPattern: /for update/i,
          });

          expect(waiters.length).toBe(2);
          expect(waiters[0].pid).not.toBe(waiters[1].pid);
          expect(waiters.every((w) => w.waitEventType === "Lock")).toBe(true);

          // Release the lock by committing lockClient
          await lockClient.query("COMMIT");

          // Both requests unblock and execute sequentially under FOR UPDATE
          const [res1, res2] = await Promise.all([req1Promise, req2Promise]);

          const statuses = [res1.status, res2.status].sort();
          expect(statuses).toEqual([201, 409]);

          const res409 = res1.status === 409 ? res1 : res2;
          expect(res409.body).toEqual({
            error: "Conflict",
            message: "Route has reached the maximum of 20 scenarios",
          });

          // Verify final PostgreSQL scenario count is exactly 20
          const [finalCount] = await connection.db
            .select({ count: sql<number>`count(*)::int` })
            .from(scenarios)
            .where(eq(scenarios.routeId, concRouteId));
          expect(finalCount.count).toBe(20);
        } finally {
          await lockClient.query("ROLLBACK").catch(() => {});
          lockClient.release();
          observer.release();
          if (req1Promise && req2Promise) {
            await Promise.allSettled([req1Promise, req2Promise]);
          }
        }
      }, 15000);

      it("synchronizes concurrent route deletion and scenario creation, returning 404 when route is deleted", async () => {
        // Create a dedicated route
        const freshRouteRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: `/concurrent-delete-${Date.now()}` });
        expect(freshRouteRes.status).toBe(201);
        const targetRouteId = freshRouteRes.body.route.id;

        const deleteClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let scenarioPromise: Promise<request.Response> | null = null;

        try {
          // Delete client begins transaction and deletes the route (exclusive lock)
          await deleteClient.query("BEGIN");
          await deleteClient.query(
            `DELETE FROM routes WHERE id = $1`,
            [targetRouteId],
          );

          // Scenario creation request is dispatched via HTTP (trigger execution with .then)
          scenarioPromise = request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${targetRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "racing-scenario",
              priority: 50,
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            })
            .then((res) => res);

          // Wait until observer sees scenario creation blocked on deleteClient's PID
          const lockWait = await waitForLockBlocker({
            observer,
            blockingPid: getClientProcessId(deleteClient),
            expectedQueryPattern: /for update/i,
          });

          expect(lockWait.waitEventType).toBe("Lock");
          expect(lockWait.blockingPids).toContain(getClientProcessId(deleteClient));

          // Commit deletion
          await deleteClient.query("COMMIT");

          // Scenario creation unblocks and returns generic 404
          const res = await scenarioPromise;
          expect(res.status).toBe(404);
          expect(res.body).toEqual({
            error: "Not Found",
            message: "Resource not found",
          });

          // Verify no scenario was persisted
          const remainingScenarios = await connection.db
            .select()
            .from(scenarios)
            .where(eq(scenarios.routeId, targetRouteId));
          expect(remainingScenarios.length).toBe(0);
        } finally {
          await deleteClient.query("ROLLBACK").catch(() => {});
          deleteClient.release();
          observer.release();
        }
      }, 15000);
    });

    describe("Scenario Creation Resource Limits", () => {
      let limitsRouteId: string;

      beforeAll(async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/limits-testing" });
        expect(routeRes.status).toBe(201);
        limitsRouteId = routeRes.body.route.id;
      });

      describe("Nesting Depth & Call-Stack Safety", () => {
        it("accepts condition value with maximum allowed nesting depth of 32 (HTTP 201)", async () => {
          let nested32: unknown = "leaf-value";
          for (let i = 0; i < 31; i++) {
            nested32 = { child: nested32 };
          }

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "depth-32-scenario",
              priority: 10,
              conditions: [
                { source: "body", property: "payload", operator: "equals", value: nested32 },
              ],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.conditions[0].value).toEqual(nested32);
        });

        it("rejects condition value exceeding maximum nesting depth of 32 at depth 33 (HTTP 400)", async () => {
          let nested33: unknown = "leaf-value";
          for (let i = 0; i < 32; i++) {
            nested33 = { child: nested33 };
          }

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "depth-33-scenario",
              priority: 11,
              conditions: [
                { source: "body", property: "payload", operator: "equals", value: nested33 },
              ],
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("Bad Request");
          expect(res.body.message).toContain("Condition value exceeds maximum nesting depth of 32");
          expect(res.body.details).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["conditions", 0, "value"],
                message: "Condition value exceeds maximum nesting depth of 32",
              }),
            ]),
          );
        });

        it("defends against stack exhaustion with 5,000 nested levels without RangeError crash", async () => {
          let deeplyNested: unknown = "bottom";
          for (let i = 0; i < 5000; i++) {
            deeplyNested = { child: deeplyNested };
          }

          // Direct inspection returns safely without throwing
          const inspection = inspectJsonValue(deeplyNested);
          expect(inspection.ok).toBe(false);
          expect(inspection.error).toBe("Condition value exceeds maximum nesting depth of 32");

          // Schema validation returns safely without throwing RangeError
          const parseResult = createScenarioSchema.safeParse({
            name: "deeply-nested-scenario",
            priority: 12,
            conditions: [
              { source: "body", property: "payload", operator: "equals", value: deeplyNested },
            ],
          });
          expect(parseResult.success).toBe(false);
          expect(parseResult.error?.issues[0]?.message).toBe(
            "Condition value exceeds maximum nesting depth of 32",
          );
          expect(parseResult.error?.issues[0]?.path).toEqual(["conditions", 0, "value"]);
        });
      });

      describe("Node Count & Wide Structures", () => {
        it("accepts condition value with maximum allowed 4,096 nodes (HTTP 201)", async () => {
          // 1 array container + 4,095 numbers = 4,096 nodes
          const nodes4096 = Array.from({ length: 4095 }, (_, i) => i);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "nodes-4096-scenario",
              priority: 20,
              conditions: [
                { source: "body", property: "items", operator: "equals", value: nodes4096 },
              ],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.conditions[0].value).toEqual(nodes4096);
        });

        it("rejects condition value exceeding 4,096 nodes at 4,097 nodes (HTTP 400)", async () => {
          // 1 array container + 4,096 numbers = 4,097 nodes
          const nodes4097 = Array.from({ length: 4096 }, (_, i) => i);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "nodes-4097-scenario",
              priority: 21,
              conditions: [
                { source: "body", property: "items", operator: "equals", value: nodes4097 },
              ],
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("Bad Request");
          expect(res.body.message).toContain("Condition value exceeds maximum node count of 4096");
          expect(res.body.details).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["conditions", 0, "value"],
                message: "Condition value exceeds maximum node count of 4096",
              }),
            ]),
          );
        });

        it("defends against wide arrays of 50,000 items without excessive heap allocation", async () => {
          const wideArray = Array.from({ length: 50000 }, () => 1);

          const inspection = inspectJsonValue(wideArray);
          expect(inspection.ok).toBe(false);
          expect(inspection.error).toBe("Condition value exceeds maximum node count of 4096");

          const parseResult = createScenarioSchema.safeParse({
            name: "wide-array-scenario",
            priority: 22,
            conditions: [
              { source: "body", property: "items", operator: "equals", value: wideArray },
            ],
          });
          expect(parseResult.success).toBe(false);
          expect(parseResult.error?.issues[0]?.message).toBe(
            "Condition value exceeds maximum node count of 4096",
          );
        });
      });

      describe("Object Validity & Inherited Properties", () => {
        it("rejects non-plain objects such as Date, Map, and RegExp with HTTP 400", async () => {
          expect(
            createConditionSchema.safeParse({
              source: "body",
              property: "timestamp",
              operator: "equals",
              value: new Date(),
            }).success,
          ).toBe(false);

          expect(
            createConditionSchema.safeParse({
              source: "body",
              property: "map",
              operator: "equals",
              value: new Map(),
            }).success,
          ).toBe(false);

          expect(
            createConditionSchema.safeParse({
              source: "body",
              property: "regex",
              operator: "equals",
              value: /abc/,
            }).success,
          ).toBe(false);

          const dateInspection = inspectJsonValue(new Date());
          expect(dateInspection.ok).toBe(false);
          expect(dateInspection.error).toBe("Condition value must be a valid JSON value");
        });

        it("examines only own properties when traversing objects, ignoring prototype properties", () => {
          try {
            // Define an enumerable property with an invalid JSON type on Object.prototype
            Object.defineProperty(Object.prototype, "pollutedProp", {
              value: new Date(),
              enumerable: true,
              configurable: true,
              writable: true,
            });

            const testObj = { ownProp: "valid-string" };

            // Traversal must ignore pollutedProp because it is not an own property.
            // If it examined inherited properties, it would traverse pollutedProp (Date) and fail.
            const inspection = inspectJsonValue(testObj);
            expect(inspection.ok).toBe(true);
          } finally {
            delete (Object.prototype as unknown as Record<string, unknown>)
              .pollutedProp;
          }
        });
      });

      describe("Condition Value Serialized Size Boundaries", () => {
        it("accepts condition value with serialized JSON size of exactly 64 KiB (65,536 bytes) (HTTP 201)", async () => {
          // JSON.stringify of "x".repeat(65534) is '"' + 65534 + '"' = 65,536 bytes UTF-8
          const exact64KiB = "x".repeat(65534);
          expect(Buffer.byteLength(JSON.stringify(exact64KiB), "utf8")).toBe(64 * 1024);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "exact-64kib-condition",
              priority: 30,
              conditions: [
                { source: "body", property: "blob", operator: "equals", value: exact64KiB },
              ],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.conditions[0].value).toBe(exact64KiB);
        });

        it("rejects condition value with serialized JSON size of 65,537 bytes (64 KiB + 1 byte) (HTTP 400)", async () => {
          const over64KiB = "x".repeat(65535);
          expect(Buffer.byteLength(JSON.stringify(over64KiB), "utf8")).toBe(64 * 1024 + 1);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "over-64kib-condition",
              priority: 31,
              conditions: [
                { source: "body", property: "blob", operator: "equals", value: over64KiB },
              ],
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("Bad Request");
          expect(res.body.message).toContain("Condition value cannot exceed 64 KiB serialized JSON");
          expect(res.body.details).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["conditions", 0, "value"],
                message: "Condition value cannot exceed 64 KiB serialized JSON",
              }),
            ]),
          );
        });

        it("accepts 4 conditions totaling exactly 256 KiB serialized JSON (HTTP 201)", async () => {
          // 4 conditions * 65,536 bytes = 262,144 bytes = 256 KiB
          const exact64KiB = "x".repeat(65534);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "exact-256kib-aggregate-conditions",
              priority: 32,
              conditions: [
                { source: "body", property: "c1", operator: "equals", value: exact64KiB },
                { source: "body", property: "c2", operator: "equals", value: exact64KiB },
                { source: "body", property: "c3", operator: "equals", value: exact64KiB },
                { source: "body", property: "c4", operator: "equals", value: exact64KiB },
              ],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.conditions).toHaveLength(4);
        });

        it("rejects conditions exceeding 256 KiB aggregate serialized JSON (HTTP 400)", async () => {
          // 4 conditions * 64 KiB = 262,144 bytes, plus 5th condition with value "x" (3 bytes)
          const exact64KiB = "x".repeat(65534);

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "over-256kib-aggregate-conditions",
              priority: 33,
              conditions: [
                { source: "body", property: "c1", operator: "equals", value: exact64KiB },
                { source: "body", property: "c2", operator: "equals", value: exact64KiB },
                { source: "body", property: "c3", operator: "equals", value: exact64KiB },
                { source: "body", property: "c4", operator: "equals", value: exact64KiB },
                { source: "body", property: "c5", operator: "equals", value: "x" },
              ],
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("Bad Request");
          expect(res.body.message).toContain("Aggregate condition values cannot exceed 256 KiB serialized JSON");
          expect(res.body.details).toEqual(
            expect.arrayContaining([
              expect.objectContaining({
                path: ["conditions"],
                message: "Aggregate condition values cannot exceed 256 KiB serialized JSON",
              }),
            ]),
          );
        });
      });

      describe("Response Headers Constraints and Boundaries", () => {
        it("accepts response headers with printable ASCII, spaces, and horizontal tab (\\t) (HTTP 201)", async () => {
          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "valid-headers-tab-ascii",
              priority: 40,
              responseHeaders: {
                "x-tab-header": "value\twith\ttab",
                "x-ascii-header": "printable ASCII: !#$%&*+-./0123456789;=?@^_`|~",
              },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.responseHeaders).toEqual({
            "x-tab-header": "value\twith\ttab",
            "x-ascii-header": "printable ASCII: !#$%&*+-./0123456789;=?@^_`|~",
          });
        });

        it("rejects ASCII control characters (\\u0001, \\u0000, \\x7F DEL) in header values (HTTP 400)", async () => {
          const resSOH = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-ctrl-soh",
              priority: 41,
              responseHeaders: { "x-soh": "val\u0001test" },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(resSOH.status).toBe(400);
          expect(resSOH.body.message).toContain('Invalid character in HTTP header "x-soh" value');

          const resNUL = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-ctrl-nul",
              priority: 42,
              responseHeaders: { "x-nul": "val\u0000test" },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(resNUL.status).toBe(400);
          expect(resNUL.body.message).toContain('Invalid character in HTTP header "x-nul" value');

          const resDEL = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-ctrl-del",
              priority: 43,
              responseHeaders: { "x-del": "val\x7Ftest" },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(resDEL.status).toBe(400);
          expect(resDEL.body.message).toContain('Invalid character in HTTP header "x-del" value');
        });

        it("rejects duplicate header names case-insensitively (HTTP 400)", async () => {
          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-duplicate-case",
              priority: 44,
              responseHeaders: {
                "Content-Type": "application/json",
                "content-type": "text/plain",
              },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("Bad Request");
          expect(res.body.message).toContain('Duplicate HTTP header name (case-insensitive): "content-type"');
        });

        it("rejects prohibited framing and hop-by-hop response headers case-insensitively on POST (HTTP 400)", async () => {
          const prohibitedHeaders = [
            "Content-Length",
            "transfer-encoding",
            "CONNECTION",
            "Keep-Alive",
            "Proxy-Connection",
            "TE",
            "Trailer",
            "Upgrade",
          ];

          for (const headerName of prohibitedHeaders) {
            const res = await request(app)
              .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
              .set("Cookie", userACookie)
              .send({
                name: `prohibited-header-${headerName.toLowerCase()}`,
                priority: 44,
                responseHeaders: {
                  [headerName]: "value",
                },
                conditions: [{ source: "header", property: "x", operator: "exists" }],
              });

            expect(res.status).toBe(400);
            expect(res.body).toEqual({
              error: "Bad Request",
              message: `HTTP header "${headerName}" is not allowed`,
              details: expect.any(Array),
            });
          }
        });

        it("accepts standard custom response headers on POST (HTTP 201)", async () => {
          const allowedHeaders = {
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
            ETag: '"v1"',
            "X-Custom-Header": "custom-value",
            "Retry-After": "30",
          };

          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "allowed-standard-headers",
              priority: 44,
              responseHeaders: allowedHeaders,
              conditions: [{ source: "header", property: "x-allowed", operator: "exists" }],
            });

          expect(res.status).toBe(201);
          expect(res.body.scenario.responseHeaders).toEqual(allowedHeaders);
        });

        it("accepts maximum 50 response headers (HTTP 201) and rejects 51 headers (HTTP 400)", async () => {
          const headers50: Record<string, string> = {};
          for (let i = 0; i < 50; i++) {
            headers50[`x-header-${i}`] = `val-${i}`;
          }

          const res50 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "headers-50-count",
              priority: 45,
              responseHeaders: headers50,
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res50.status).toBe(201);
          expect(Object.keys(res50.body.scenario.responseHeaders)).toHaveLength(50);

          const headers51: Record<string, string> = { ...headers50, "x-header-extra": "extra" };
          const res51 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "headers-51-count",
              priority: 46,
              responseHeaders: headers51,
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res51.status).toBe(400);
          expect(res51.body.message).toContain("Response headers cannot exceed 50 entries");
        });

        it("accepts header name of 256 bytes (HTTP 201) and rejects 257 bytes (HTTP 400)", async () => {
          const name256 = "a".repeat(256);
          const res256 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-name-256",
              priority: 47,
              responseHeaders: { [name256]: "val" },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res256.status).toBe(201);

          const name257 = "a".repeat(257);
          const res257 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-name-257",
              priority: 48,
              responseHeaders: { [name257]: "val" },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res257.status).toBe(400);
          expect(res257.body.message).toContain("exceeds maximum size of 256 bytes");
        });

        it("accepts header value of 8,192 bytes (HTTP 201) and rejects 8,193 bytes (HTTP 400)", async () => {
          const val8192 = "a".repeat(8192);
          const res8192 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-val-8192",
              priority: 49,
              responseHeaders: { "x-large-val": val8192 },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res8192.status).toBe(201);
          expect(res8192.body.scenario.responseHeaders["x-large-val"]).toHaveLength(8192);

          const val8193 = "a".repeat(8193);
          const res8193 = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "header-val-8193",
              priority: 50,
              responseHeaders: { "x-large-val": val8193 },
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(res8193.status).toBe(400);
          expect(res8193.body.message).toContain('HTTP header "x-large-val" value exceeds maximum size of 8 KiB');
        });

        it("accepts aggregate headers of exactly 256 KiB (HTTP 201) and rejects 256 KiB + 1 byte (HTTP 400)", async () => {
          // 32 headers: each name is 4 bytes ("h-00" to "h-31"), value is 8,188 bytes -> 8,192 bytes per header
          // 32 * 8,192 = 262,144 bytes = 256 KiB
          const headers256KiB: Record<string, string> = {};
          for (let i = 0; i < 32; i++) {
            const name = "h-" + String(i).padStart(2, "0");
            headers256KiB[name] = "v".repeat(8188);
          }

          const resExact = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "headers-exact-256kib",
              priority: 51,
              responseHeaders: headers256KiB,
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(resExact.status).toBe(201);

          // Over 256 KiB by 1 byte: increment the first value to 8,189 bytes (still <= 8,192 bytes individual limit)
          const headersOver256KiB: Record<string, string> = {
            ...headers256KiB,
            "h-00": "v".repeat(8189),
          };

          const resOver = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${limitsRouteId}/scenarios`)
            .set("Cookie", userACookie)
            .send({
              name: "headers-over-256kib",
              priority: 52,
              responseHeaders: headersOver256KiB,
              conditions: [{ source: "header", property: "x", operator: "exists" }],
            });
          expect(resOver.status).toBe(400);
          expect(resOver.body.message).toContain("Aggregate response headers cannot exceed 256 KiB");
        });
      });
    });
  },
);

describeWithDatabase(
  "Scenario Retrieval Endpoint (GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // User A (Primary)
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let projectA2Id: string;
    let endpointAId: string;
    let endpointA2Id: string;
    let endpointA3Id: string;
    let routeAId: string;
    let routeA2Id: string;
    let routeA3Id: string;
    let routeA4Id: string;
    let defaultScenarioAId: string;
    let conditionalScenarioAId: string;
    let scenarioA2Id: string;
    let scenarioA3Id: string;
    let scenarioA4Id: string;

    // User B (Foreign user for ownership isolation)
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;
    let routeBId: string;
    let defaultScenarioBId: string;
    let scenarioBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-scenarios-retrieval-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `sc-retrieval-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectAId = projARes.body.project.id;

      // Create Project A2 (sibling project) under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.endpoint.id;

      // Create Endpoint A2 (sibling endpoint) under Project A
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Endpoint A3 under Project A2 (cross-project endpoint)
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.endpoint.id;

      // Create Route A under Endpoint A
      const routeARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/items" });
      expect(routeARes.status).toBe(201);
      routeAId = routeARes.body.route.id;

      // Retrieve default scenario of Route A (seeded automatically on route creation)
      const [defaultScA] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeAId), eq(scenarios.isDefault, true)));
      expect(defaultScA).toBeDefined();
      defaultScenarioAId = defaultScA.id;

      // Create Route A2 (sibling route under Endpoint A)
      const routeA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/items" });
      expect(routeA2Res.status).toBe(201);
      routeA2Id = routeA2Res.body.route.id;

      // Create Route A3 under Endpoint A2 (cross-endpoint route)
      const routeA3Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/orders" });
      expect(routeA3Res.status).toBe(201);
      routeA3Id = routeA3Res.body.route.id;

      // Create Route A4 under Endpoint A3 (cross-project route)
      const routeA4Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/reports" });
      expect(routeA4Res.status).toBe(201);
      routeA4Id = routeA4Res.body.route.id;

      // Create Conditional Scenario under Route A with multiple conditions
      const condScRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "gold-tier",
          priority: 50,
          statusCode: 200,
          responseBody: JSON.stringify({ tier: "gold" }),
          responseHeaders: { "x-tier": "gold", "content-type": "application/json" },
          delayMs: 25,
          conditions: [
            { source: "header", property: "x-token", operator: "equals", value: "gold-secret" },
            { source: "query", property: "active", operator: "equals", value: true },
          ],
        });
      expect(condScRes.status).toBe(201);
      conditionalScenarioAId = condScRes.body.scenario.id;

      // Create Scenario under Route A2 (for route mismatch testing)
      const scA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA2Id}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "sibling-route-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-sibling", operator: "exists" }],
        });
      expect(scA2Res.status).toBe(201);
      scenarioA2Id = scA2Res.body.scenario.id;

      // Create Scenario under Route A3 (for cross-endpoint testing)
      const scA3Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes/${routeA3Id}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "cross-endpoint-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-cross-ep", operator: "exists" }],
        });
      expect(scA3Res.status).toBe(201);
      scenarioA3Id = scA3Res.body.scenario.id;

      // Create Scenario under Route A4 (for cross-project testing)
      const scA4Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes/${routeA4Id}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "cross-project-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-cross-proj", operator: "exists" }],
        });
      expect(scA4Res.status).toBe(201);
      scenarioA4Id = scA4Res.body.scenario.id;

      // Register User B
      const userBEmail = `sc-retrieval-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Create Route B under Endpoint B
      const routeBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/beta" });
      expect(routeBRes.status).toBe(201);
      routeBId = routeBRes.body.route.id;

      const [defaultScB] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeBId), eq(scenarios.isDefault, true)));
      expect(defaultScB).toBeDefined();
      defaultScenarioBId = defaultScB.id;

      // Create Scenario under Route B (for foreign ownership isolation testing)
      const scBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios`)
        .set("Cookie", userBCookie)
        .send({
          name: "user-b-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-user-b", operator: "exists" }],
        });
      expect(scBRes.status).toBe(201);
      scenarioBId = scBRes.body.scenario.id;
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

    describe("Authentication", () => {
      it("rejects unauthenticated request with HTTP 401", async () => {
        const res = await request(app).get(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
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
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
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
            `/api/projects/not-a-valid-uuid/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid project ID format");
        expect(res.body.details).toEqual(expect.any(Array));
      });

      it("rejects invalid endpointId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/not-a-valid-uuid/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid endpoint ID format");
        expect(res.body.details).toEqual(expect.any(Array));
      });

      it("rejects invalid routeId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/not-a-valid-uuid/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid route ID format");
        expect(res.body.details).toEqual(expect.any(Array));
      });

      it("rejects invalid scenarioId format with HTTP 400", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/not-a-valid-uuid`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid scenario ID format");
        expect(res.body.details).toEqual(expect.any(Array));
      });
    });

    describe("Resource Hierarchy and Authorization (404 Masking)", () => {
      it("returns generic 404 for nonexistent projectId", async () => {
        const nonexistentProjectId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${nonexistentProjectId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for foreign-owned project (User B's project accessed by User A)", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios/${defaultScenarioBId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent endpointId", async () => {
        const nonexistentEndpointId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${nonexistentEndpointId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for endpoint belonging to another project", async () => {
        // endpointA3Id belongs to projectA2Id, queried under projectAId
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointA3Id}/routes/${routeA4Id}/scenarios/${scenarioA4Id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent routeId", async () => {
        const nonexistentRouteId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${nonexistentRouteId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for route belonging to another endpoint", async () => {
        // routeA3Id belongs to endpointA2Id, queried under endpointAId
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA3Id}/scenarios/${scenarioA3Id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent scenarioId", async () => {
        const nonexistentScenarioId = crypto.randomUUID();
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${nonexistentScenarioId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for scenario belonging to another route", async () => {
        // scenarioA2Id belongs to routeA2Id, queried under routeAId
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioA2Id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for scenario belonging to another endpoint or project", async () => {
        // scenarioA3Id belongs to routeA3Id under endpointA2Id, queried under routeAId and endpointAId
        const res1 = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioA3Id}`,
          )
          .set("Cookie", userACookie);

        expect(res1.status).toBe(404);
        expect(res1.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });

        // scenarioA4Id belongs to projectA2Id, queried under projectAId
        const res2 = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioA4Id}`,
          )
          .set("Cookie", userACookie);

        expect(res2.status).toBe(404);
        expect(res2.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for scenario owned by another user", async () => {
        // scenarioBId is owned by User B, queried by User A under User A's project/endpoint/route
        const res1 = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioBId}`,
          )
          .set("Cookie", userACookie);

        expect(res1.status).toBe(404);
        expect(res1.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });

        // scenarioBId queried by User A under User B's project/endpoint/route
        const res2 = await request(app)
          .get(
            `/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios/${scenarioBId}`,
          )
          .set("Cookie", userACookie);

        expect(res2.status).toBe(404);
        expect(res2.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });
    });

    describe("Successful Retrieval and Projections", () => {
      it("retrieves a default scenario with conditions: []", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          scenario: {
            id: defaultScenarioAId,
            routeId: routeAId,
            name: "success",
            isDefault: true,
            priority: null,
            statusCode: 200,
            responseBody: JSON.stringify(
              {
                ok: true,
                message: "Mock endpoint is ready",
                data: {
                  id: 1,
                  name: "Example resource",
                },
              },
              null,
              2,
            ),
            responseHeaders: {
              "Content-Type": "application/json",
            },
            delayMs: 0,
            failureType: null,
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            conditions: [],
          },
        });
      });

      it("retrieves a conditional scenario with multiple conditions", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.scenario).toMatchObject({
          id: conditionalScenarioAId,
          routeId: routeAId,
          name: "gold-tier",
          isDefault: false,
          priority: 50,
          statusCode: 200,
          responseBody: JSON.stringify({ tier: "gold" }),
          responseHeaders: { "x-tier": "gold", "content-type": "application/json" },
          delayMs: 25,
          failureType: null,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        });
        expect(res.body.scenario.conditions).toHaveLength(2);
        expect(res.body.scenario.conditions).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              scenarioId: conditionalScenarioAId,
              source: "header",
              property: "x-token",
              operator: "equals",
              value: "gold-secret",
            }),
            expect.objectContaining({
              scenarioId: conditionalScenarioAId,
              source: "query",
              property: "active",
              operator: "equals",
              value: true,
            }),
          ]),
        );
      });

      it("returns exact thirteen-field scenario response projection and validates field types", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(Object.keys(res.body)).toEqual(["scenario"]);

        const s = res.body.scenario;
        const scenarioKeys = Object.keys(s).sort();
        expect(scenarioKeys).toEqual([
          "conditions",
          "createdAt",
          "delayMs",
          "failureType",
          "id",
          "isDefault",
          "name",
          "priority",
          "responseBody",
          "responseHeaders",
          "routeId",
          "statusCode",
          "updatedAt",
        ]);

        expect(typeof s.id).toBe("string");
        expect(typeof s.routeId).toBe("string");
        expect(typeof s.name).toBe("string");
        expect(typeof s.isDefault).toBe("boolean");
        expect(typeof s.priority).toBe("number");
        expect(typeof s.statusCode).toBe("number");
        expect(typeof s.responseBody).toBe("string");
        expect(typeof s.responseHeaders).toBe("object");
        expect(typeof s.delayMs).toBe("number");
        expect(s.failureType).toBeNull();
        expect(typeof s.createdAt).toBe("string");
        expect(typeof s.updatedAt).toBe("string");
        expect(Array.isArray(s.conditions)).toBe(true);

        expect(Number.isNaN(Date.parse(s.createdAt))).toBe(false);
        expect(Number.isNaN(Date.parse(s.updatedAt))).toBe(false);

        // Verify parent and internal database fields are strictly omitted
        expect((s as any).projectId).toBeUndefined();
        expect((s as any).endpointId).toBeUndefined();
        expect((s as any).ownerId).toBeUndefined();
      });

      it("returns exact seven-field condition response projection and validates field types", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.scenario.conditions.length).toBeGreaterThan(0);

        for (const cond of res.body.scenario.conditions) {
          const condKeys = Object.keys(cond).sort();
          expect(condKeys).toEqual([
            "createdAt",
            "id",
            "operator",
            "property",
            "scenarioId",
            "source",
            "value",
          ]);

          expect(typeof cond.id).toBe("string");
          expect(typeof cond.scenarioId).toBe("string");
          expect(typeof cond.source).toBe("string");
          expect(typeof cond.property).toBe("string");
          expect(typeof cond.operator).toBe("string");
          expect(typeof cond.createdAt).toBe("string");
          expect(Number.isNaN(Date.parse(cond.createdAt))).toBe(false);

          // Verify parent and internal database fields are strictly omitted
          expect((cond as any).routeId).toBeUndefined();
          expect((cond as any).endpointId).toBeUndefined();
          expect((cond as any).projectId).toBeUndefined();
        }
      });
    });

    describe("Condition Ordering", () => {
      it("orders conditions deterministically by createdAt ASC and id ASC tie-breaking", async () => {
        // Dedicated route for ordering assertions
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/ordering-test" });
        expect(routeRes.status).toBe(201);
        const orderRouteId = routeRes.body.route.id;

        // Create scenario
        const [orderSc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: orderRouteId,
            name: "ordering-scenario",
            isDefault: false,
            priority: 100,
            statusCode: 200,
          })
          .returning();

        // Condition 1: Older createdAt
        const [cOlder] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: orderSc.id,
            source: "header",
            property: "x-older",
            operator: "exists",
            value: null,
            createdAt: new Date("2026-01-01T08:00:00.000Z"),
          })
          .returning();

        // Condition 2: Newer createdAt
        const [cNewer] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: orderSc.id,
            source: "query",
            property: "newer",
            operator: "exists",
            value: null,
            createdAt: new Date("2026-01-01T09:00:00.000Z"),
          })
          .returning();

        // Conditions 3 & 4: Identical createdAt timestamp to test id ASC tie-breaking
        const tieTimestamp = new Date("2026-01-01T10:00:00.000Z");
        const [tieIdFirst, tieIdSecond] = [crypto.randomUUID(), crypto.randomUUID()].sort();

        // Insert tieIdSecond FIRST, followed by tieIdFirst, guaranteeing insertion order conflicts with id ASC
        const [cTieSecond] = await connection.db
          .insert(scenarioConditions)
          .values({
            id: tieIdSecond,
            scenarioId: orderSc.id,
            source: "header",
            property: "tie-b",
            operator: "exists",
            value: null,
            createdAt: tieTimestamp,
          })
          .returning();

        const [cTieFirst] = await connection.db
          .insert(scenarioConditions)
          .values({
            id: tieIdFirst,
            scenarioId: orderSc.id,
            source: "header",
            property: "tie-a",
            operator: "exists",
            value: null,
            createdAt: tieTimestamp,
          })
          .returning();

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${orderRouteId}/scenarios/${orderSc.id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        const expectedTieOrder = [cTieSecond.id, cTieFirst.id].sort((a, b) =>
          a < b ? -1 : a > b ? 1 : 0,
        );

        const returnedConditionIds = res.body.scenario.conditions.map(
          (c: any) => c.id,
        );

        expect(returnedConditionIds).toEqual([
          cOlder.id,
          cNewer.id,
          ...expectedTieOrder,
        ]);
      });
    });

    describe("JSON Values and Type Preservation", () => {
      it("preserves strings, numbers, booleans, arrays, and nested objects in condition values", async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/json-values-test" });
        expect(routeRes.status).toBe(201);
        const jsonRouteId = routeRes.body.route.id;

        const [jsonSc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: jsonRouteId,
            name: "json-rich-scenario",
            isDefault: false,
            priority: 200,
            statusCode: 200,
          })
          .returning();

        // 1. String value
        const [cStr] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "header",
            property: "x-string",
            operator: "equals",
            value: "test-value",
          })
          .returning();

        // 2. Integer number
        const [cInt] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "body",
            property: "count",
            operator: "equals",
            value: 42,
          })
          .returning();

        // 3. Float number
        const [cFloat] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "body",
            property: "score",
            operator: "equals",
            value: 99.5,
          })
          .returning();

        // 4. Boolean true and false
        const [cBoolTrue] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "query",
            property: "is_active",
            operator: "equals",
            value: true,
          })
          .returning();

        const [cBoolFalse] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "query",
            property: "is_deleted",
            operator: "equals",
            value: false,
          })
          .returning();

        // 5. Array value
        const [cArr] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "body",
            property: "tags",
            operator: "equals",
            value: ["alpha", 123, true, null],
          })
          .returning();

        // 6. Nested object value
        const nestedData = {
          user: {
            id: 101,
            profile: {
              role: "admin",
              permissions: ["read", "write"],
            },
          },
        };
        const [cObj] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: jsonSc.id,
            source: "body",
            property: "profile",
            operator: "equals",
            value: nestedData,
          })
          .returning();

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${jsonRouteId}/scenarios/${jsonSc.id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        const conditionsById = new Map<string, any>(
          res.body.scenario.conditions.map((c: any) => [c.id, c]),
        );

        expect(conditionsById.get(cStr.id).value).toBe("test-value");
        expect(conditionsById.get(cInt.id).value).toBe(42);
        expect(conditionsById.get(cFloat.id).value).toBe(99.5);
        expect(conditionsById.get(cBoolTrue.id).value).toBe(true);
        expect(conditionsById.get(cBoolFalse.id).value).toBe(false);
        expect(conditionsById.get(cArr.id).value).toEqual(["alpha", 123, true, null]);
        expect(conditionsById.get(cObj.id).value).toEqual(nestedData);
      });

      it("handles JSON null vs SQL NULL correctly in both HTTP response and direct database representations", async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/null-representations-test" });
        expect(routeRes.status).toBe(201);
        const nullRouteId = routeRes.body.route.id;

        const [nullSc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: nullRouteId,
            name: "null-scenario",
            isDefault: false,
            priority: 300,
            statusCode: 200,
          })
          .returning();

        // Condition 1: exists operator with SQL NULL value
        const [cSqlNull] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: nullSc.id,
            source: "header",
            property: "x-token",
            operator: "exists",
            value: null,
          })
          .returning();

        // Condition 2: equals operator with JSON null ('null'::jsonb) value
        const [cJsonNull] = await connection.db
          .insert(scenarioConditions)
          .values({
            scenarioId: nullSc.id,
            source: "body",
            property: "nullable_field",
            operator: "equals",
            value: sql`'null'::jsonb`,
          })
          .returning();

        // 1. Direct database verification: verify actual database representation
        const [sqlNullDbRow] = await connection.db
          .select({
            valIsNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(eq(scenarioConditions.id, cSqlNull.id));

        expect(sqlNullDbRow.valIsNull).toBe(true);
        expect(sqlNullDbRow.jsonbType).toBeNull();

        const [jsonNullDbRow] = await connection.db
          .select({
            valIsNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(eq(scenarioConditions.id, cJsonNull.id));

        expect(jsonNullDbRow.valIsNull).toBe(false);
        expect(jsonNullDbRow.jsonbType).toBe("null");

        // 2. HTTP response verification: HTTP JSON serialization represents both as null
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${nullRouteId}/scenarios/${nullSc.id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        const conditionsById = new Map<string, any>(
          res.body.scenario.conditions.map((c: any) => [c.id, c]),
        );

        expect(conditionsById.get(cSqlNull.id).value).toBeNull();
        expect(conditionsById.get(cJsonNull.id).value).toBeNull();
      });

      it("preserves responseHeaders object and custom responseBody", async () => {
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/headers-and-body-test" });
        expect(routeRes.status).toBe(201);
        const headersRouteId = routeRes.body.route.id;

        const customHeaders = {
          "x-api-version": "2026-11-01",
          "content-type": "application/json; charset=utf-8",
          "x-rate-limit-remaining": "99",
        };
        const customBody = JSON.stringify({ message: "Hello, ShadowAPI!" });

        const [customSc] = await connection.db
          .insert(scenarios)
          .values({
            routeId: headersRouteId,
            name: "headers-and-body-scenario",
            isDefault: false,
            priority: 400,
            statusCode: 201,
            responseBody: customBody,
            responseHeaders: customHeaders,
            delayMs: 100,
            failureType: null,
          })
          .returning();

        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${headersRouteId}/scenarios/${customSc.id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.scenario.responseHeaders).toEqual(customHeaders);
        expect(res.body.scenario.responseBody).toBe(customBody);
        expect(res.body.scenario.statusCode).toBe(201);
        expect(res.body.scenario.delayMs).toBe(100);
      });
    });

    describe("Read-Only Guarantees", () => {
      it("performs read-only retrieval without mutating scenario, condition, or route records", async () => {
        // Dedicated route with scenario and conditions
        const routeRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/read-only-retrieval-check" });
        expect(routeRes.status).toBe(201);
        const roRouteId = routeRes.body.route.id;

        const [roScenario] = await connection.db
          .insert(scenarios)
          .values({
            routeId: roRouteId,
            name: "read-only-scenario",
            isDefault: false,
            priority: 500,
            statusCode: 200,
            responseBody: JSON.stringify({ readOnly: true }),
            responseHeaders: { "x-ro": "verified" },
            delayMs: 50,
            failureType: null,
          })
          .returning();

        await connection.db.insert(scenarioConditions).values([
          {
            scenarioId: roScenario.id,
            source: "header",
            property: "x-ro-check-1",
            operator: "exists",
            value: null,
          },
          {
            scenarioId: roScenario.id,
            source: "query",
            property: "x-ro-check-2",
            operator: "equals",
            value: "ro-val",
          },
        ]);

        // 1. Snapshot database records before retrieval
        const [scenarioBefore] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, roScenario.id));
        expect(scenarioBefore).toBeDefined();

        const conditionsBefore = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, roScenario.id))
          .orderBy(asc(scenarioConditions.id));
        expect(conditionsBefore).toHaveLength(2);

        const [routeBefore] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, roRouteId));
        expect(routeBefore).toBeDefined();

        // 2. Execute retrieval via HTTP GET
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${roRouteId}/scenarios/${roScenario.id}`,
          )
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);

        // 3. Snapshot database records after retrieval
        const [scenarioAfter] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, roScenario.id));
        expect(scenarioAfter).toBeDefined();

        const conditionsAfter = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, roScenario.id))
          .orderBy(asc(scenarioConditions.id));

        const [routeAfter] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, roRouteId));
        expect(routeAfter).toBeDefined();

        // 4. Assert all database values and timestamps remain strictly unchanged
        expect(scenarioAfter.id).toBe(scenarioBefore.id);
        expect(scenarioAfter.routeId).toBe(scenarioBefore.routeId);
        expect(scenarioAfter.name).toBe(scenarioBefore.name);
        expect(scenarioAfter.isDefault).toBe(scenarioBefore.isDefault);
        expect(scenarioAfter.priority).toBe(scenarioBefore.priority);
        expect(scenarioAfter.statusCode).toBe(scenarioBefore.statusCode);
        expect(scenarioAfter.responseBody).toBe(scenarioBefore.responseBody);
        expect(scenarioAfter.responseHeaders).toEqual(scenarioBefore.responseHeaders);
        expect(scenarioAfter.delayMs).toBe(scenarioBefore.delayMs);
        expect(scenarioAfter.failureType).toBe(scenarioBefore.failureType);
        expect(scenarioAfter.createdAt.getTime()).toBe(scenarioBefore.createdAt.getTime());
        expect(scenarioAfter.updatedAt.getTime()).toBe(scenarioBefore.updatedAt.getTime());

        expect(conditionsAfter).toEqual(conditionsBefore);

        expect(routeAfter.id).toBe(routeBefore.id);
        expect(routeAfter.createdAt.getTime()).toBe(routeBefore.createdAt.getTime());
        expect(routeAfter.updatedAt.getTime()).toBe(routeBefore.updatedAt.getTime());
      });
    });
  },
);

describeWithDatabase(
  "Scenario Updating Endpoint (PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // User A (Primary)
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let projectA2Id: string;
    let endpointAId: string;
    let endpointA2Id: string;
    let routeAId: string;
    let routeA2Id: string;
    let defaultScenarioAId: string;
    let conditionalScenarioAId: string;
    let siblingScenarioAId: string;

    // User B (Foreign user for ownership isolation)
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;
    let routeBId: string;
    let defaultScenarioBId: string;
    let scenarioBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-scenarios-update-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `sc-update-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectAId = projARes.body.project.id;

      // Create Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.endpoint.id;

      // Create Endpoint A2 under Project A2
      const epA2Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Route A under Endpoint A
      const routeARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/items" });
      expect(routeARes.status).toBe(201);
      routeAId = routeARes.body.route.id;

      const [defaultScA] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeAId), eq(scenarios.isDefault, true)));
      expect(defaultScA).toBeDefined();
      defaultScenarioAId = defaultScA.id;

      // Create Route A2 under Endpoint A2
      const routeA2Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/other-items" });
      expect(routeA2Res.status).toBe(201);
      routeA2Id = routeA2Res.body.route.id;

      // Create Conditional Scenario on Route A
      const condScRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "vip-discount",
          priority: 100,
          statusCode: 200,
          responseBody: JSON.stringify({ discount: 0.2 }),
          responseHeaders: { "x-tier": "vip" },
          delayMs: 50,
          failureType: null,
          conditions: [
            { source: "header", property: "x-vip", operator: "equals", value: "true" },
          ],
        });
      expect(condScRes.status).toBe(201);
      conditionalScenarioAId = condScRes.body.scenario.id;

      // Create Sibling Scenario on Route A
      const sibScRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "standard-user",
          priority: 50,
          statusCode: 200,
          conditions: [
            { source: "header", property: "x-standard", operator: "exists" },
          ],
        });
      expect(sibScRes.status).toBe(201);
      siblingScenarioAId = sibScRes.body.scenario.id;

      // Register User B
      const userBEmail = `sc-update-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Create Route B under Endpoint B
      const routeBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/beta" });
      expect(routeBRes.status).toBe(201);
      routeBId = routeBRes.body.route.id;

      const [defaultScB] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeBId), eq(scenarios.isDefault, true)));
      expect(defaultScB).toBeDefined();
      defaultScenarioBId = defaultScB.id;

      // Create Scenario under Route B
      const scBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios`)
        .set("Cookie", userBCookie)
        .send({
          name: "user-b-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-user-b", operator: "exists" }],
        });
      expect(scBRes.status).toBe(201);
      scenarioBId = scBRes.body.scenario.id;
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

    describe("Authentication", () => {
      it("rejects unauthenticated request with HTTP 401", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .send({ name: "new-name" });
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid session cookie with HTTP 401", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", "better-auth.session_token=invalid-token-12345")
          .send({ name: "new-name" });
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
          .patch(`/api/projects/not-a-uuid/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid project ID format");
      });

      it("rejects invalid endpointId format with HTTP 400", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/not-a-uuid/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid endpoint ID format");
      });

      it("rejects invalid routeId format with HTTP 400", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/not-a-uuid/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid route ID format");
      });

      it("rejects invalid scenarioId format with HTTP 400", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/not-a-uuid`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid scenario ID format");
      });
    });

    describe("Resource Hierarchy and Authorization (404 Masking)", () => {
      const nonExistentUuid = "00000000-0000-4000-8000-000000000000";

      it("returns generic 404 for nonexistent projectId", async () => {
        const res = await request(app)
          .patch(`/api/projects/${nonExistentUuid}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for foreign-owned project (User B's project accessed by User A)", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios/${scenarioBId}`)
          .set("Cookie", userACookie)
          .send({ name: "hacked-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for nonexistent endpointId", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${nonExistentUuid}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for endpoint belonging to another project", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for nonexistent routeId", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${nonExistentUuid}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for route belonging to another endpoint", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA2Id}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for nonexistent scenarioId", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${nonExistentUuid}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });

      it("returns generic 404 for scenario belonging to another route", async () => {
        // scenarioBId belongs to routeBId
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioBId}`)
          .set("Cookie", userACookie)
          .send({ name: "new-name" });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found", message: "Resource not found" });
      });
    });

    describe("Default Scenario Updates & Restrictions", () => {
      it("updates scalar fields on default scenario while keeping isDefault: true", async () => {
        const updatePayload = {
          name: "default-fallback-renamed",
          statusCode: 200,
          responseBody: JSON.stringify({ status: "default fallback response" }),
          responseHeaders: { "x-default-header": "v1" },
          delayMs: 120,
          failureType: null,
        };

        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`)
          .set("Cookie", userACookie)
          .send(updatePayload);

        expect(res.status).toBe(200);
        expect(res.body.scenario.id).toBe(defaultScenarioAId);
        expect(res.body.scenario.name).toBe("default-fallback-renamed");
        expect(res.body.scenario.isDefault).toBe(true);
        expect(res.body.scenario.priority).toBeNull();
        expect(res.body.scenario.statusCode).toBe(200);
        expect(res.body.scenario.responseBody).toBe(JSON.stringify({ status: "default fallback response" }));
        expect(res.body.scenario.responseHeaders).toEqual({ "x-default-header": "v1" });
        expect(res.body.scenario.delayMs).toBe(120);
        expect(res.body.scenario.failureType).toBeNull();
        expect(res.body.scenario.conditions).toEqual([]);

        // Verify in database
        const [dbScenario] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, defaultScenarioAId));
        expect(dbScenario.isDefault).toBe(true);
        expect(dbScenario.name).toBe("default-fallback-renamed");
        expect(dbScenario.priority).toBeNull();
      });

      it("rejects priority update on default scenario with HTTP 400", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ priority: 100 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Default scenario cannot have a priority");
      });

      it("rejects conditions update on default scenario with HTTP 400", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`)
          .set("Cookie", userACookie)
          .send({
            conditions: [
              { source: "query", property: "q", operator: "exists" },
            ],
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Default scenario cannot have conditions");
      });
    });

    describe("Conditional Scenario Updates & Partial Updates", () => {
      it("updates scalar fields on conditional scenario", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({
            name: "vip-discount-updated",
            priority: 250,
            statusCode: 202,
            delayMs: 300,
            failureType: "http_error",
          });

        expect(res.status).toBe(200);
        expect(res.body.scenario.name).toBe("vip-discount-updated");
        expect(res.body.scenario.priority).toBe(250);
        expect(res.body.scenario.statusCode).toBe(202);
        expect(res.body.scenario.delayMs).toBe(300);
        expect(res.body.scenario.failureType).toBe("http_error");
        expect(res.body.scenario.conditions).toHaveLength(1);
      });

      it("preserves omitted fields when updating only one field", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ delayMs: 450 });

        expect(res.status).toBe(200);
        expect(res.body.scenario.delayMs).toBe(450);
        // Preserved previous values
        expect(res.body.scenario.name).toBe("vip-discount-updated");
        expect(res.body.scenario.priority).toBe(250);
        expect(res.body.scenario.statusCode).toBe(202);
        expect(res.body.scenario.failureType).toBe("http_error");
        expect(res.body.scenario.conditions).toHaveLength(1);
      });

      it("clears nullable fields when explicit null is passed", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({
            responseBody: null,
            responseHeaders: null,
            failureType: null,
          });

        expect(res.status).toBe(200);
        expect(res.body.scenario.responseBody).toBeNull();
        expect(res.body.scenario.responseHeaders).toBeNull();
        expect(res.body.scenario.failureType).toBeNull();

        // Verify in database
        const [dbRow] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, conditionalScenarioAId));
        expect(dbRow.responseBody).toBeNull();
        expect(dbRow.responseHeaders).toBeNull();
        expect(dbRow.failureType).toBeNull();
      });

      it("rejects prohibited framing and hop-by-hop response headers case-insensitively on PATCH (HTTP 400)", async () => {
        const prohibitedHeaders = [
          "Content-Length",
          "transfer-encoding",
          "CONNECTION",
          "Keep-Alive",
          "Proxy-Connection",
          "TE",
          "Trailer",
          "Upgrade",
        ];

        for (const headerName of prohibitedHeaders) {
          const res = await request(app)
            .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
            .set("Cookie", userACookie)
            .send({
              responseHeaders: {
                [headerName]: "value",
              },
            });

          expect(res.status).toBe(400);
          expect(res.body).toEqual({
            error: "Bad Request",
            message: `HTTP header "${headerName}" is not allowed`,
            details: expect.any(Array),
          });
        }
      });

      it("accepts standard custom response headers on PATCH (HTTP 200)", async () => {
        const allowedHeaders = {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          ETag: '"v2"',
          "X-Custom-Header": "updated-value",
          "Retry-After": "60",
        };

        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({
            responseHeaders: allowedHeaders,
          });

        expect(res.status).toBe(200);
        expect(res.body.scenario.responseHeaders).toEqual(allowedHeaders);
      });
    });

    describe("Effective Body and Status Code Compatibility", () => {
      let bodyRouteId: string;
      let bodyScenarioId: string;

      beforeAll(async () => {
        const rRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/body-status-checks" });
        bodyRouteId = rRes.body.route.id;

        const scRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${bodyRouteId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "scenario-with-body",
            priority: 100,
            statusCode: 200,
            responseBody: '{"message":"hello"}',
            conditions: [{ source: "header", property: "x-t", operator: "exists" }],
          });
        bodyScenarioId = scRes.body.scenario.id;
      });

      it("rejects updating statusCode to 204 when existing scenario has a non-null responseBody", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${bodyRouteId}/scenarios/${bodyScenarioId}`)
          .set("Cookie", userACookie)
          .send({ statusCode: 204 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Status code 204 cannot have a response body");
      });

      it("accepts updating statusCode to 204 when responseBody: null is explicitly provided", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${bodyRouteId}/scenarios/${bodyScenarioId}`)
          .set("Cookie", userACookie)
          .send({ statusCode: 204, responseBody: null });

        expect(res.status).toBe(200);
        expect(res.body.scenario.statusCode).toBe(204);
        expect(res.body.scenario.responseBody).toBeNull();
      });

      it("rejects updating responseBody to string when existing scenario has statusCode 204", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${bodyRouteId}/scenarios/${bodyScenarioId}`)
          .set("Cookie", userACookie)
          .send({ responseBody: "{\"msg\":\"forbidden\"}" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Status code 204 cannot have a response body");
      });

      it("accepts updating responseBody to string when statusCode is simultaneously updated to 200", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${bodyRouteId}/scenarios/${bodyScenarioId}`)
          .set("Cookie", userACookie)
          .send({ statusCode: 200, responseBody: "{\"msg\":\"allowed\"}" });

        expect(res.status).toBe(200);
        expect(res.body.scenario.statusCode).toBe(200);
        expect(res.body.scenario.responseBody).toBe("{\"msg\":\"allowed\"}");
      });
    });

    describe("Scenario Name Uniqueness & Conflict Handling", () => {
      it("rejects renaming scenario to an existing scenario name on the same route with HTTP 409", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "standard-user" }); // name of siblingScenarioAId

        expect(res.status).toBe(409);
        expect(res.body).toEqual({
          error: "Conflict",
          message: "Scenario name already exists on this route",
        });
      });

      it("allows updating scenario fields while keeping the scenario's own current name", async () => {
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ name: "standard-user", delayMs: 10 });

        expect(res.status).toBe(200);
        expect(res.body.scenario.name).toBe("standard-user");
        expect(res.body.scenario.delayMs).toBe(10);
      });
    });

    describe("Conditions Replacement & Atomic Rollback", () => {
      let condTestRouteId: string;
      let condTestScenarioId: string;

      beforeAll(async () => {
        const rRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/cond-replace-test" });
        condTestRouteId = rRes.body.route.id;

        const scRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${condTestRouteId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "initial-scenario",
            priority: 50,
            conditions: [
              { source: "query", property: "old1", operator: "exists" },
              { source: "query", property: "old2", operator: "equals", value: "old-val" },
            ],
          });
        condTestScenarioId = scRes.body.scenario.id;
      });

      it("replaces existing conditions with new conditions atomically and orders them deterministically", async () => {
        const tieIdFirst = "00000000-0000-4000-8000-000000000001";
        const tieIdSecond = "00000000-0000-4000-8000-000000000002";

        const newConditions = [
          { source: "header" as const, property: "x-new-1", operator: "exists" as const },
          { source: "body" as const, property: "data.null", operator: "equals" as const, value: null },
          { source: "query" as const, property: "search", operator: "equals" as const, value: "hello" },
        ];

        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${condTestRouteId}/scenarios/${condTestScenarioId}`)
          .set("Cookie", userACookie)
          .send({
            name: "conditions-replaced",
            conditions: newConditions,
          });

        expect(res.status).toBe(200);
        expect(res.body.scenario.name).toBe("conditions-replaced");
        expect(res.body.scenario.conditions).toHaveLength(3);

        // Verify old conditions are gone
        const allDbConditions = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, condTestScenarioId));
        expect(allDbConditions).toHaveLength(3);
        const properties = allDbConditions.map((c) => c.property);
        expect(properties).not.toContain("old1");
        expect(properties).not.toContain("old2");
        expect(properties).toContain("x-new-1");
        expect(properties).toContain("data.null");
        expect(properties).toContain("search");

        // Verify SQL NULL for exists and JSON null for equals in Drizzle deserialization
        const existsCond = allDbConditions.find((c) => c.property === "x-new-1");
        expect(existsCond?.value).toBeNull();

        const jsonNullCond = allDbConditions.find((c) => c.property === "data.null");
        expect(jsonNullCond?.value).toBeNull(); // serializes to null in JS driver

        // Direct database verification using raw SQL to distinguish SQL NULL from JSONB 'null'::jsonb
        const [sqlNullDb] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, condTestScenarioId),
              eq(scenarioConditions.property, "x-new-1"),
            ),
          );

        expect(sqlNullDb.isSqlNull).toBe(true);
        expect(sqlNullDb.jsonbType).toBeNull();

        const [jsonNullDb] = await connection.db
          .select({
            id: scenarioConditions.id,
            isSqlNull: sql<boolean>`${scenarioConditions.value} IS NULL`,
            jsonbType: sql<string | null>`jsonb_typeof(${scenarioConditions.value})`,
          })
          .from(scenarioConditions)
          .where(
            and(
              eq(scenarioConditions.scenarioId, condTestScenarioId),
              eq(scenarioConditions.property, "data.null"),
            ),
          );

        expect(jsonNullDb.isSqlNull).toBe(false);
        expect(jsonNullDb.jsonbType).toBe("null");
      });

      it("replaces conditions when updating only conditions and preserves scalar fields", async () => {
        // 1. Create a dedicated route and conditional scenario with known scalar values and conditions
        const rRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/cond-only-update" });
        const routeId = rRes.body.route.id;

        const scRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "scalar-preserve-test",
            priority: 450,
            statusCode: 201,
            responseBody: JSON.stringify({ preserved: true }),
            responseHeaders: { "x-preserved-header": "test-val" },
            delayMs: 120,
            failureType: "http_error",
            conditions: [
              { source: "query", property: "old_a", operator: "exists" },
              { source: "body", property: "old_b", operator: "equals", value: 123 },
            ],
          });
        expect(scRes.status).toBe(201);
        const scenarioId = scRes.body.scenario.id;

        // 2. Query PostgreSQL directly to capture existing state
        const [scBefore] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, scenarioId));

        const condsBefore = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, scenarioId));

        expect(condsBefore).toHaveLength(2);
        const oldConditionIds = condsBefore.map((c) => c.id);

        // 3. Send HTTP PATCH containing only the replacement conditions
        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeId}/scenarios/${scenarioId}`)
          .set("Cookie", userACookie)
          .send({
            conditions: [
              {
                source: "header",
                property: "x-only-condition",
                operator: "exists",
              },
            ],
          });

        // 4. Assert HTTP response
        expect(res.status).toBe(200);
        expect(res.body.scenario).toBeDefined();
        expect(res.body.scenario.id).toBe(scenarioId);
        expect(res.body.scenario.conditions).toHaveLength(1);
        expect(res.body.scenario.conditions[0]).toMatchObject({
          scenarioId,
          source: "header",
          property: "x-only-condition",
          operator: "exists",
          value: null,
        });

        // Assert all scalar fields remain unchanged in HTTP response
        expect(res.body.scenario.name).toBe("scalar-preserve-test");
        expect(res.body.scenario.priority).toBe(450);
        expect(res.body.scenario.statusCode).toBe(201);
        expect(res.body.scenario.responseBody).toBe(JSON.stringify({ preserved: true }));
        expect(res.body.scenario.responseHeaders).toEqual({ "x-preserved-header": "test-val" });
        expect(res.body.scenario.delayMs).toBe(120);
        expect(res.body.scenario.failureType).toBe("http_error");
        expect(res.body.scenario.isDefault).toBe(false);

        // Assert updatedAt is strictly greater than its previous value
        const updatedTime = new Date(res.body.scenario.updatedAt).getTime();
        expect(updatedTime).toBeGreaterThan(scBefore.updatedAt.getTime());

        // 5. Query PostgreSQL directly to verify state
        const [scAfter] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, scenarioId));

        expect(scAfter.name).toBe(scBefore.name);
        expect(scAfter.priority).toBe(scBefore.priority);
        expect(scAfter.statusCode).toBe(scBefore.statusCode);
        expect(scAfter.responseBody).toBe(scBefore.responseBody);
        expect(scAfter.responseHeaders).toEqual(scBefore.responseHeaders);
        expect(scAfter.delayMs).toBe(scBefore.delayMs);
        expect(scAfter.failureType).toBe(scBefore.failureType);
        expect(scAfter.isDefault).toBe(scBefore.isDefault);
        expect(scAfter.createdAt.getTime()).toBe(scBefore.createdAt.getTime());
        expect(scAfter.updatedAt.getTime()).toBe(updatedTime);
        expect(scAfter.updatedAt.getTime()).toBeGreaterThan(scBefore.updatedAt.getTime());

        const condsAfter = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, scenarioId));

        // PostgreSQL contains exactly the replacement condition collection
        expect(condsAfter).toHaveLength(1);
        expect(condsAfter[0].property).toBe("x-only-condition");
        expect(condsAfter[0].source).toBe("header");
        expect(condsAfter[0].operator).toBe("exists");
        expect(condsAfter[0].value).toBeNull();

        // The old condition IDs are absent and replacement condition has a newly generated ID
        const newConditionId = condsAfter[0].id;
        for (const oldId of oldConditionIds) {
          expect(newConditionId).not.toBe(oldId);
        }
        expect(oldConditionIds).not.toContain(newConditionId);
        expect(res.body.scenario.conditions[0].id).toBe(newConditionId);
      });

      it("rolls back transaction completely if condition insertion fails", async () => {
        // Read current state before failure
        const [scBefore] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, condTestScenarioId));
        const condsBefore = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, condTestScenarioId));

        // Create failing DB proxy that throws during condition insert
        const spiedDb = new Proxy(connection.db, {
          get(target, prop) {
            if (prop === "transaction") {
              return async (callback: any) => {
                return target.transaction(async (realTx: any) => {
                  const spiedTx = new Proxy(realTx, {
                    get(t, p) {
                      if (p === "insert") {
                        return (table: any) => {
                          if (table === scenarioConditions) {
                            throw new Error("Simulated condition replacement failure");
                          }
                          return realTx.insert(table);
                        };
                      }
                      return (t as any)[p];
                    },
                  });
                  return callback(spiedTx);
                });
              };
            }
            return (target as any)[prop];
          },
        });

        const failingApp = createApp({ auth, db: spiedDb });

        const res = await request(failingApp)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${condTestRouteId}/scenarios/${condTestScenarioId}`)
          .set("Cookie", userACookie)
          .send({
            name: "should-not-persist-rollback",
            conditions: [
              { source: "query", property: "fail-prop", operator: "exists" },
            ],
          });

        expect(res.status).toBe(500);

        // Verify scenario row was NOT updated
        const [scAfter] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, condTestScenarioId));
        expect(scAfter.name).toBe(scBefore.name);
        expect(scAfter.updatedAt.getTime()).toBe(scBefore.updatedAt.getTime());

        // Verify original conditions were NOT deleted
        const condsAfter = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, condTestScenarioId));
        expect(condsAfter.length).toBe(condsBefore.length);
      });
    });

    describe("Monotonic updatedAt Advancement & Unaffected Siblings", () => {
      it("advances updatedAt strictly on update", async () => {
        const [before] = await connection.db
          .select({ updatedAt: scenarios.updatedAt })
          .from(scenarios)
          .where(eq(scenarios.id, siblingScenarioAId));

        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ delayMs: 75 });

        expect(res.status).toBe(200);
        const updatedTime = new Date(res.body.scenario.updatedAt).getTime();
        expect(updatedTime).toBeGreaterThan(before.updatedAt.getTime());
      });

      it("advances updatedAt on immediate consecutive update", async () => {
        const res1 = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ delayMs: 80 });
        expect(res1.status).toBe(200);
        const time1 = new Date(res1.body.scenario.updatedAt).getTime();

        const res2 = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ delayMs: 85 });
        expect(res2.status).toBe(200);
        const time2 = new Date(res2.body.scenario.updatedAt).getTime();

        expect(time2).toBeGreaterThan(time1);
      });

      it("preserves sibling scenarios on the same route and sibling routes unmodified", async () => {
        const [defScBefore] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, defaultScenarioAId));

        const res = await request(app)
          .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
          .set("Cookie", userACookie)
          .send({ delayMs: 90 });
        expect(res.status).toBe(200);

        const [defScAfter] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, defaultScenarioAId));
        expect(defScAfter.updatedAt.getTime()).toBe(defScBefore.updatedAt.getTime());
        expect(defScAfter.name).toBe(defScBefore.name);
      });
    });

    describe("Pessimistic Row Locking and Concurrency", () => {
      it("synchronizes concurrent updates on the same scenario with FOR UPDATE OF scenarios", async () => {
        const lockClient = await connection.pool.connect();
        const observer = await connection.pool.connect();

        let patchReqPromise: Promise<request.Response> | null = null;

        try {
          await lockClient.query("BEGIN");
          // Lock target scenario row exclusively
          await lockClient.query(
            "SELECT id FROM scenarios WHERE id = $1 FOR UPDATE",
            [siblingScenarioAId],
          );

          // Dispatch PATCH request in background; it must wait for lock
          patchReqPromise = request(app)
            .patch(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${siblingScenarioAId}`)
            .set("Cookie", userACookie)
            .send({ delayMs: 999 })
            .then((res) => res);

          // Wait until the PATCH handler is blocked waiting for lock on scenarios
          const waiters = await waitForLockWaiters({
            observer,
            blockingPid: getClientProcessId(lockClient),
            expectedCount: 1,
            expectedQueryPattern: /for update/i,
            timeoutMs: 5000,
          });
          expect(waiters.length).toBeGreaterThanOrEqual(1);

          // Release manual lock by committing
          await lockClient.query("COMMIT");

          // The blocked request should now complete successfully
          const res = await patchReqPromise;
          expect(res.status).toBe(200);
          expect(res.body.scenario.delayMs).toBe(999);
        } finally {
          let rollbackError: Error | undefined;
          try {
            await lockClient.query("ROLLBACK");
          } catch (err) {
            rollbackError = err instanceof Error ? err : new Error(String(err));
          }

          try {
            if (rollbackError) {
              lockClient.release(rollbackError);
            } else {
              lockClient.release();
            }
          } catch {
            // Avoid masking original test failure with cleanup errors
          }

          try {
            observer.release();
          } catch {
            // Avoid masking original test failure with cleanup errors
          }

          if (patchReqPromise) {
            await Promise.allSettled([patchReqPromise]);
          }
        }
      }, 15000);
    });
  },
);

describeWithDatabase(
  "Scenario Deletion Endpoint (DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId/scenarios/:scenarioId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // User A (Primary)
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let projectA2Id: string;
    let endpointAId: string;
    let endpointA2Id: string;
    let routeAId: string;
    let routeA2Id: string;
    let defaultScenarioAId: string;
    let conditionalScenarioAId: string;
    let siblingScenarioAId: string;

    // User B (Foreign user for ownership isolation)
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;
    let routeBId: string;
    let defaultScenarioBId: string;
    let scenarioBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-scenarios-delete-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `sc-del-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectAId = projARes.body.project.id;

      // Create Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A under Project A
      const epARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha" });
      expect(epARes.status).toBe(201);
      endpointAId = epARes.body.endpoint.id;

      // Create Endpoint A2 under Project A2
      const epA2Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Route A under Endpoint A
      const routeARes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/items" });
      expect(routeARes.status).toBe(201);
      routeAId = routeARes.body.route.id;

      const [defaultScA] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeAId), eq(scenarios.isDefault, true)));
      expect(defaultScA).toBeDefined();
      defaultScenarioAId = defaultScA.id;

      // Create Route A2 under Endpoint A2
      const routeA2Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/other-items" });
      expect(routeA2Res.status).toBe(201);
      routeA2Id = routeA2Res.body.route.id;

      // Create Conditional Scenario on Route A
      const condScRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "vip-discount",
          priority: 100,
          statusCode: 200,
          responseBody: JSON.stringify({ discount: 0.2 }),
          responseHeaders: { "x-tier": "vip" },
          delayMs: 50,
          failureType: null,
          conditions: [
            { source: "header", property: "x-vip", operator: "equals", value: "true" },
          ],
        });
      expect(condScRes.status).toBe(201);
      conditionalScenarioAId = condScRes.body.scenario.id;

      // Create Sibling Scenario on Route A
      const sibScRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
        .set("Cookie", userACookie)
        .send({
          name: "standard-user",
          priority: 50,
          statusCode: 200,
          conditions: [
            { source: "header", property: "x-standard", operator: "exists" },
          ],
        });
      expect(sibScRes.status).toBe(201);
      siblingScenarioAId = sibScRes.body.scenario.id;

      // Register User B
      const userBEmail = `sc-del-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Create Route B under Endpoint B
      const routeBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/beta" });
      expect(routeBRes.status).toBe(201);
      routeBId = routeBRes.body.route.id;

      const [defaultScB] = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .where(and(eq(scenarios.routeId, routeBId), eq(scenarios.isDefault, true)));
      expect(defaultScB).toBeDefined();
      defaultScenarioBId = defaultScB.id;

      // Create Scenario under Route B
      const scBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios`)
        .set("Cookie", userBCookie)
        .send({
          name: "user-b-scenario",
          priority: 10,
          conditions: [{ source: "header", property: "x-user-b", operator: "exists" }],
        });
      expect(scBRes.status).toBe(201);
      scenarioBId = scBRes.body.scenario.id;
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

    describe("Authentication and validation", () => {
      it("rejects unauthenticated request with HTTP 401", async () => {
        const res = await request(app).delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
        );
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid session cookie with HTTP 401", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", "better-auth.session_token=invalid-token");
        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid projectId format with HTTP 400", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/not-a-uuid/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid project ID format");
      });

      it("rejects invalid endpointId format with HTTP 400", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/not-a-uuid/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid endpoint ID format");
      });

      it("rejects invalid routeId format with HTTP 400", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/not-a-uuid/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid route ID format");
      });

      it("rejects invalid scenarioId format with HTTP 400", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/not-a-uuid`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toBe("Invalid scenario ID format");
      });
    });

    describe("Ownership and resource isolation (Generic 404 Masking)", () => {
      it("returns generic 404 for nonexistent projectId", async () => {
        const nonExistentProjId = crypto.randomUUID();
        const res = await request(app)
          .delete(
            `/api/projects/${nonExistentProjId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for foreign-owned project (User B's project accessed by User A)", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}/scenarios/${scenarioBId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent endpointId", async () => {
        const nonExistentEndpointId = crypto.randomUUID();
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${nonExistentEndpointId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for endpoint belonging to another project", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent routeId", async () => {
        const nonExistentRouteId = crypto.randomUUID();
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${nonExistentRouteId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for route belonging to another endpoint", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeA2Id}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic 404 for nonexistent scenarioId", async () => {
        const nonExistentScenarioId = crypto.randomUUID();
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${nonExistentScenarioId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Scenario not found",
        });
      });

      it("returns generic 404 for scenario belonging to another route", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${scenarioBId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Scenario not found",
        });
      });
    });

    describe("Default scenario protection", () => {
      it("rejects deletion of default scenario with HTTP 400", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${defaultScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Default scenario cannot be deleted",
        });
      });

      it("verifies default scenario and route remain completely intact in PostgreSQL", async () => {
        const [defaultSc] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, defaultScenarioAId));
        expect(defaultSc).toBeDefined();
        expect(defaultSc.isDefault).toBe(true);
        expect(defaultSc.name).toBe("success");
        expect(defaultSc.routeId).toBe(routeAId);
      });
    });

    describe("Successful deletion and access restrictions", () => {
      let targetScenarioId: string;

      beforeAll(async () => {
        const createRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "scenario-to-delete",
            priority: 200,
            statusCode: 200,
            conditions: [
              { source: "query", property: "del", operator: "exists" },
            ],
          });
        expect(createRes.status).toBe(201);
        targetScenarioId = createRes.body.scenario.id;
      });

      it("allows owner to delete conditional scenario, returning HTTP 204 with empty body", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScenarioId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(204);
        expect(res.body).toEqual({});
        expect(res.text).toBe("");
      });

      it("verifies deleted scenario row no longer exists in PostgreSQL", async () => {
        const rows = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, targetScenarioId));
        expect(rows.length).toBe(0);
      });

      it("returns generic 404 on repeated deletion of the same scenario", async () => {
        const res = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScenarioId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Scenario not found",
        });
      });

      it("verifies deleted scenario cannot be retrieved via GET", async () => {
        const res = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScenarioId}`,
          )
          .set("Cookie", userACookie);
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("verifies deleted scenario cannot be updated via PATCH", async () => {
        const res = await request(app)
          .patch(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScenarioId}`,
          )
          .set("Cookie", userACookie)
          .send({ delayMs: 100 });
        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });
    });

    describe("Database integrity (Cascades, Request History, Sibling Isolation)", () => {
      let cascadeScenarioId: string;
      let historyRecordId: string;

      beforeAll(async () => {
        const createRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "cascade-history-scenario",
            priority: 300,
            statusCode: 202,
            conditions: [
              { source: "header", property: "x-cascade-1", operator: "exists" },
              { source: "query", property: "q", operator: "equals", value: "test" },
            ],
          });
        expect(createRes.status).toBe(201);
        cascadeScenarioId = createRes.body.scenario.id;

        // Verify conditions exist in DB
        const condRows = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, cascadeScenarioId));
        expect(condRows.length).toBe(2);

        // Insert request history record referencing this scenario
        const [histRecord] = await connection.db
          .insert(requestHistory)
          .values({
            projectId: projectAId,
            endpointId: endpointAId,
            routeId: routeAId,
            scenarioId: cascadeScenarioId,
            scenarioName: "cascade-history-scenario",
            httpMethod: "POST",
            path: "/items",
            statusCode: 202,
            durationMs: 42,
            delayMs: 0,
            matched: true,
          })
          .returning();
        expect(histRecord).toBeDefined();
        historyRecordId = histRecord.id;
      });

      it("cascades deletion across scenario conditions in PostgreSQL and sets scenario_id to NULL in request_history", async () => {
        const delRes = await request(app)
          .delete(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${cascadeScenarioId}`,
          )
          .set("Cookie", userACookie);
        expect(delRes.status).toBe(204);

        // Verify scenario row is deleted
        const scRows = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, cascadeScenarioId));
        expect(scRows.length).toBe(0);

        // Verify conditions were automatically deleted via ON DELETE CASCADE
        const condRows = await connection.db
          .select()
          .from(scenarioConditions)
          .where(eq(scenarioConditions.scenarioId, cascadeScenarioId));
        expect(condRows.length).toBe(0);

        // Verify request_history record remains, scenario_id is SQL NULL, and metadata is preserved
        const sqlResult = await connection.db.execute(
          sql`SELECT
            id,
            scenario_id,
            (scenario_id IS NULL) AS "scenarioIdIsNull",
            scenario_name,
            project_id,
            endpoint_id,
            route_id,
            http_method,
            path,
            status_code,
            duration_ms,
            delay_ms,
            matched
          FROM request_history
          WHERE id = ${historyRecordId}`,
        );

        expect(sqlResult.rows.length).toBe(1);
        const row = sqlResult.rows[0];
        expect(row.scenarioIdIsNull).toBe(true);
        expect(row.scenario_id).toBeNull();
        expect(row.scenario_name).toBe("cascade-history-scenario");
        expect(row.project_id).toBe(projectAId);
        expect(row.endpoint_id).toBe(endpointAId);
        expect(row.route_id).toBe(routeAId);
        expect(row.http_method).toBe("POST");
        expect(row.path).toBe("/items");
        expect(row.status_code).toBe(202);
        expect(row.duration_ms).toBe(42);
        expect(row.delay_ms).toBe(0);
        expect(row.matched).toBe(true);
      });

      it("preserves sibling scenarios on the same route and sibling routes unmodified", async () => {
        // Default scenario remains intact
        const [defaultSc] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, defaultScenarioAId));
        expect(defaultSc).toBeDefined();
        expect(defaultSc.isDefault).toBe(true);

        // Sibling scenario remains intact
        const [siblingSc] = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.id, siblingScenarioAId));
        expect(siblingSc).toBeDefined();
        expect(siblingSc.name).toBe("standard-user");

        // Sibling route remains intact
        const [siblingRoute] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, routeA2Id));
        expect(siblingRoute).toBeDefined();
      });
    });

    describe("Concurrency and serialization", () => {
      it("serializes concurrent PATCH and DELETE when PATCH holds lock first (DELETE waits and subsequently succeeds)", async () => {
        // Create a conditional scenario for concurrency test 1
        const createRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "concurrency-sc-1",
            priority: 400,
            conditions: [{ source: "header", property: "x-c1", operator: "exists" }],
          });
        expect(createRes.status).toBe(201);
        const targetScId = createRes.body.scenario.id;

        const lockClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let delReqPromise: Promise<request.Response> | null = null;

        try {
          await lockClient.query("BEGIN");
          // Hold exclusive lock on the scenario simulating a concurrent PATCH holding the lock
          await lockClient.query(
            "SELECT id FROM scenarios WHERE id = $1 FOR UPDATE",
            [targetScId],
          );

          // Dispatch DELETE request in background; it must wait for lock on scenarios
          delReqPromise = request(app)
            .delete(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScId}`,
            )
            .set("Cookie", userACookie)
            .then((res) => res);

          // Wait until the DELETE handler is blocked waiting for lock
          const waiters = await waitForLockWaiters({
            observer,
            blockingPid: getClientProcessId(lockClient),
            expectedCount: 1,
            expectedQueryPattern: /for update/i,
            timeoutMs: 5000,
          });
          expect(waiters.length).toBeGreaterThanOrEqual(1);

          // Simulate PATCH committing an update
          await lockClient.query(
            "UPDATE scenarios SET delay_ms = 123 WHERE id = $1",
            [targetScId],
          );
          await lockClient.query("COMMIT");

          // The blocked DELETE request unblocks, re-reads updated row, deletes it, and returns 204
          const res = await delReqPromise;
          expect(res.status).toBe(204);

          // Verify row is deleted in DB
          const rows = await connection.db
            .select()
            .from(scenarios)
            .where(eq(scenarios.id, targetScId));
          expect(rows.length).toBe(0);
        } finally {
          let rollbackError: Error | undefined;
          try {
            await lockClient.query("ROLLBACK");
          } catch (err) {
            rollbackError = err instanceof Error ? err : new Error(String(err));
          }

          try {
            if (rollbackError) {
              lockClient.release(rollbackError);
            } else {
              lockClient.release();
            }
          } catch {
            // Avoid masking original test failure
          }

          try {
            observer.release();
          } catch {
            // Avoid masking original test failure
          }

          if (delReqPromise) {
            await Promise.allSettled([delReqPromise]);
          }
        }
      }, 15000);

      it("serializes concurrent PATCH and DELETE when DELETE holds lock first (PATCH waits and subsequently returns 404)", async () => {
        // Create a conditional scenario for concurrency test 2
        const createRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`)
          .set("Cookie", userACookie)
          .send({
            name: "concurrency-sc-2",
            priority: 450,
            conditions: [{ source: "header", property: "x-c2", operator: "exists" }],
          });
        expect(createRes.status).toBe(201);
        const targetScId = createRes.body.scenario.id;

        const lockClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let patchReqPromise: Promise<request.Response> | null = null;

        try {
          await lockClient.query("BEGIN");
          // Hold exclusive lock on the scenario simulating a concurrent DELETE holding the lock
          await lockClient.query(
            "SELECT id FROM scenarios WHERE id = $1 FOR UPDATE",
            [targetScId],
          );

          // Dispatch PATCH request in background; it must wait for lock on scenarios
          patchReqPromise = request(app)
            .patch(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${targetScId}`,
            )
            .set("Cookie", userACookie)
            .send({ delayMs: 888 })
            .then((res) => res);

          // Wait until the PATCH handler is blocked waiting for lock
          const waiters = await waitForLockWaiters({
            observer,
            blockingPid: getClientProcessId(lockClient),
            expectedCount: 1,
            expectedQueryPattern: /for update/i,
            timeoutMs: 5000,
          });
          expect(waiters.length).toBeGreaterThanOrEqual(1);

          // Simulate DELETE deleting the row and committing
          await lockClient.query("DELETE FROM scenarios WHERE id = $1", [targetScId]);
          await lockClient.query("COMMIT");

          // The blocked PATCH request unblocks, discovers row was deleted, and returns generic 404
          const res = await patchReqPromise;
          expect(res.status).toBe(404);
          expect(res.body).toEqual({
            error: "Not Found",
            message: "Resource not found",
          });

          // Verify row is deleted in DB
          const rows = await connection.db
            .select()
            .from(scenarios)
            .where(eq(scenarios.id, targetScId));
          expect(rows.length).toBe(0);
        } finally {
          let rollbackError: Error | undefined;
          try {
            await lockClient.query("ROLLBACK");
          } catch (err) {
            rollbackError = err instanceof Error ? err : new Error(String(err));
          }

          try {
            if (rollbackError) {
              lockClient.release(rollbackError);
            } else {
              lockClient.release();
            }
          } catch {
            // Avoid masking original test failure
          }

          try {
            observer.release();
          } catch {
            // Avoid masking original test failure
          }

          if (patchReqPromise) {
            await Promise.allSettled([patchReqPromise]);
          }
        }
      }, 15000);
    });

    describe("Unsupported path_param condition rejection and legacy compatibility", () => {
      it("rejects newly submitted path_param conditions on POST with HTTP 400", async () => {
        const res = await request(app)
          .post(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie)
          .send({
            name: "path-param-rejected-post",
            priority: 15,
            conditions: [
              { source: "path_param", property: "id", operator: "equals", value: "123" },
            ],
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toContain("path_param");
        expect(res.body.message).toContain("not currently supported");
      });

      it("rejects newly submitted path_param conditions on PATCH with HTTP 400 without modifying stored conditions", async () => {
        const beforeRes = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(beforeRes.status).toBe(200);
        const beforeConditions = beforeRes.body.scenario.conditions;

        const patchRes = await request(app)
          .patch(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie)
          .send({
            conditions: [
              { source: "path_param", property: "userId", operator: "exists" },
            ],
          });

        expect(patchRes.status).toBe(400);
        expect(patchRes.body.error).toBe("Bad Request");
        expect(patchRes.body.message).toContain("path_param");
        expect(patchRes.body.message).toContain("not currently supported");

        const afterRes = await request(app)
          .get(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${conditionalScenarioAId}`,
          )
          .set("Cookie", userACookie);
        expect(afterRes.status).toBe(200);
        expect(afterRes.body.scenario.conditions).toEqual(beforeConditions);
      });

      it("preserves legacy stored path_param conditions on GET and non-condition PATCH, and allows replacing them", async () => {
        const [legacyScenario] = await connection.db
          .insert(scenarios)
          .values({
            routeId: routeAId,
            name: "legacy-path-param-scenario",
            isDefault: false,
            priority: 25,
            statusCode: 200,
          })
          .returning({ id: scenarios.id });

        await connection.db.insert(scenarioConditions).values({
          scenarioId: legacyScenario!.id,
          source: "path_param",
          property: "userId",
          operator: "exists",
          value: null,
        });

        try {
          const getRes = await request(app)
            .get(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${legacyScenario!.id}`,
            )
            .set("Cookie", userACookie);
          expect(getRes.status).toBe(200);
          expect(getRes.body.scenario.conditions).toHaveLength(1);
          expect(getRes.body.scenario.conditions[0].source).toBe("path_param");

          const patchMetaRes = await request(app)
            .patch(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${legacyScenario!.id}`,
            )
            .set("Cookie", userACookie)
            .send({ name: "legacy-path-param-renamed" });
          expect(patchMetaRes.status).toBe(200);
          expect(patchMetaRes.body.scenario.conditions).toHaveLength(1);
          expect(patchMetaRes.body.scenario.conditions[0].source).toBe("path_param");

          const patchReplaceRes = await request(app)
            .patch(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${legacyScenario!.id}`,
            )
            .set("Cookie", userACookie)
            .send({
              conditions: [
                { source: "query", property: "userId", operator: "exists" },
              ],
            });
          expect(patchReplaceRes.status).toBe(200);
          expect(patchReplaceRes.body.scenario.conditions).toHaveLength(1);
          expect(patchReplaceRes.body.scenario.conditions[0].source).toBe("query");
        } finally {
          await connection.db
            .delete(scenarios)
            .where(eq(scenarios.id, legacyScenario!.id));
        }
      });

      it("continues to accept supported condition sources (query, body, header) on POST and PATCH", async () => {
        const postRes = await request(app)
          .post(
            `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios`,
          )
          .set("Cookie", userACookie)
          .send({
            name: "supported-sources-scenario",
            priority: 30,
            conditions: [
              { source: "query", property: "q", operator: "equals", value: "1" },
              { source: "body", property: "active", operator: "equals", value: true },
              { source: "header", property: "x-env", operator: "exists" },
            ],
          });
        expect(postRes.status).toBe(201);
        const createdId = postRes.body.scenario.id;

        try {
          const patchRes = await request(app)
            .patch(
              `/api/projects/${projectAId}/endpoints/${endpointAId}/routes/${routeAId}/scenarios/${createdId}`,
            )
            .set("Cookie", userACookie)
            .send({
              conditions: [
                { source: "header", property: "x-role", operator: "equals", value: "admin" },
              ],
            });
          expect(patchRes.status).toBe(200);
          expect(patchRes.body.scenario.conditions).toHaveLength(1);
          expect(patchRes.body.scenario.conditions[0].source).toBe("header");
        } finally {
          await connection.db
            .delete(scenarios)
            .where(eq(scenarios.id, createdId));
        }
      });
    });
  },
);

describe("Scenario Update Schema (updateScenarioSchema & responseHeadersSchema)", () => {
  describe("Valid partial updates and supported fields", () => {
    it("accepts updating only name", () => {
      const res = updateScenarioSchema.safeParse({ name: "updated-name" });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.name).toBe("updated-name");
        expect(res.data.priority).toBeUndefined();
        expect(res.data.statusCode).toBeUndefined();
        expect(res.data.responseBody).toBeUndefined();
        expect(res.data.responseHeaders).toBeUndefined();
        expect(res.data.delayMs).toBeUndefined();
        expect(res.data.failureType).toBeUndefined();
        expect(res.data.conditions).toBeUndefined();
      }
    });

    it("accepts updating only priority", () => {
      const res = updateScenarioSchema.safeParse({ priority: 500 });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.priority).toBe(500);
      }
    });

    it("accepts updating only statusCode", () => {
      const res = updateScenarioSchema.safeParse({ statusCode: 404 });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.statusCode).toBe(404);
      }
    });

    it("accepts updating only responseBody (string)", () => {
      const res = updateScenarioSchema.safeParse({
        responseBody: '{"msg":"ok"}',
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.responseBody).toBe('{"msg":"ok"}');
      }
    });

    it("accepts updating only responseHeaders (object)", () => {
      const res = updateScenarioSchema.safeParse({
        responseHeaders: { "x-custom": "value" },
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.responseHeaders).toEqual({ "x-custom": "value" });
      }
    });

    it("accepts updating only delayMs", () => {
      const res = updateScenarioSchema.safeParse({ delayMs: 1500 });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.delayMs).toBe(1500);
      }
    });

    it("accepts updating only failureType", () => {
      const res = updateScenarioSchema.safeParse({ failureType: "timeout" });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.failureType).toBe("timeout");
      }
    });

    it("accepts updating only conditions", () => {
      const res = updateScenarioSchema.safeParse({
        conditions: [
          {
            source: "query",
            property: "search",
            operator: "equals",
            value: "test",
          },
        ],
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.conditions).toHaveLength(1);
      }
    });

    it("accepts updating all supported fields simultaneously", () => {
      const payload: UpdateScenarioInput = {
        name: "all-fields",
        priority: 100,
        statusCode: 200,
        responseBody: '{"all":true}',
        responseHeaders: { "content-type": "application/json" },
        delayMs: 250,
        failureType: "http_error",
        conditions: [
          { source: "header", property: "x-token", operator: "exists" },
        ],
      };
      const res = updateScenarioSchema.safeParse(payload);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.name).toBe("all-fields");
        expect(res.data.priority).toBe(100);
        expect(res.data.statusCode).toBe(200);
        expect(res.data.responseBody).toBe('{"all":true}');
        expect(res.data.responseHeaders).toEqual({
          "content-type": "application/json",
        });
        expect(res.data.delayMs).toBe(250);
        expect(res.data.failureType).toBe("http_error");
        expect(res.data.conditions).toHaveLength(1);
      }
    });
  });

  describe("Explicit null handling vs omission", () => {
    it("distinguishes explicit null for responseBody", () => {
      const res = updateScenarioSchema.safeParse({ responseBody: null });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.responseBody).toBeNull();
      }
    });

    it("distinguishes explicit null for responseHeaders", () => {
      const res = updateScenarioSchema.safeParse({ responseHeaders: null });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.responseHeaders).toBeNull();
      }
    });

    it("distinguishes explicit null for failureType", () => {
      const res = updateScenarioSchema.safeParse({ failureType: null });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.failureType).toBeNull();
      }
    });

    it("preserves undefined for omitted nullable fields", () => {
      const res = updateScenarioSchema.safeParse({ name: "no-nulls" });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.responseBody).toBeUndefined();
        expect(res.data.responseHeaders).toBeUndefined();
        expect(res.data.failureType).toBeUndefined();
      }
    });

    it("rejects explicit null for non-nullable fields", () => {
      expect(
        updateScenarioSchema.safeParse({ name: null }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ priority: null }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ statusCode: null }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ delayMs: null }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ conditions: null }).success,
      ).toBe(false);
    });
  });

  describe("Validation of invalid values, empty objects, and unknown properties", () => {
    it("rejects an empty object", () => {
      const res = updateScenarioSchema.safeParse({});
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(
          "At least one field must be provided for update",
        );
      }
    });

    it("rejects unknown properties (strict object)", () => {
      expect(
        updateScenarioSchema.safeParse({ unknownField: "val" }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ id: "123", name: "test" }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ routeId: "123", name: "test" })
          .success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ isDefault: true, name: "test" })
          .success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({
          createdAt: new Date().toISOString(),
          name: "test",
        }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({
          updatedAt: new Date().toISOString(),
          name: "test",
        }).success,
      ).toBe(false);
    });

    it("rejects invalid name formats (empty, whitespace-only, > 100 chars)", () => {
      expect(updateScenarioSchema.safeParse({ name: "" }).success).toBe(
        false,
      );
      expect(updateScenarioSchema.safeParse({ name: "   " }).success).toBe(
        false,
      );
      expect(
        updateScenarioSchema.safeParse({ name: "a".repeat(101) }).success,
      ).toBe(false);
    });

    it("rejects invalid priority (< 1, > 1000, non-integer)", () => {
      expect(updateScenarioSchema.safeParse({ priority: 0 }).success).toBe(
        false,
      );
      expect(
        updateScenarioSchema.safeParse({ priority: 1001 }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ priority: 10.5 }).success,
      ).toBe(false);
    });

    it("rejects invalid statusCode (< 200, > 599, non-integer)", () => {
      expect(
        updateScenarioSchema.safeParse({ statusCode: 199 }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ statusCode: 600 }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ statusCode: 200.5 }).success,
      ).toBe(false);
    });

    it("rejects invalid delayMs (< 0, > 30000, non-integer)", () => {
      expect(updateScenarioSchema.safeParse({ delayMs: -1 }).success).toBe(
        false,
      );
      expect(
        updateScenarioSchema.safeParse({ delayMs: 30001 }).success,
      ).toBe(false);
      expect(
        updateScenarioSchema.safeParse({ delayMs: 10.5 }).success,
      ).toBe(false);
    });

    it("rejects invalid failureType", () => {
      expect(
        updateScenarioSchema.safeParse({ failureType: "invalid_type" })
          .success,
      ).toBe(false);
    });

    it("rejects responseBody exceeding 1 MiB", () => {
      const oversizedBody = "a".repeat(1024 * 1024 + 1);
      const res = updateScenarioSchema.safeParse({ responseBody: oversizedBody });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(
          "Response body cannot exceed 1 MiB",
        );
      }
    });

    it("rejects explicit statusCode (204/205/304) with non-null responseBody", () => {
      expect(
        updateScenarioSchema.safeParse({
          statusCode: 204,
          responseBody: "should not be here",
        }).success,
      ).toBe(false);

      expect(
        updateScenarioSchema.safeParse({
          statusCode: 205,
          responseBody: "should not be here",
        }).success,
      ).toBe(false);

      expect(
        updateScenarioSchema.safeParse({
          statusCode: 304,
          responseBody: "should not be here",
        }).success,
      ).toBe(false);

      // Status 204 with explicit responseBody: null is allowed
      expect(
        updateScenarioSchema.safeParse({
          statusCode: 204,
          responseBody: null,
        }).success,
      ).toBe(true);
    });
  });

  describe("Conditions validation and aggregate limits in updateScenarioSchema", () => {
    it("rejects empty conditions array (minimum 1 condition)", () => {
      const res = updateScenarioSchema.safeParse({ conditions: [] });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(
          "At least one condition is required",
        );
      }
    });

    it("rejects conditions array exceeding 20 conditions", () => {
      const conditions = Array.from({ length: 21 }, (_, i) => ({
        source: "query" as const,
        property: `p${i}`,
        operator: "exists" as const,
      }));
      const res = updateScenarioSchema.safeParse({ conditions });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe(
          "Maximum of 20 conditions per scenario",
        );
      }
    });

    it("accepts exactly 20 valid conditions", () => {
      const conditions = Array.from({ length: 20 }, (_, i) => ({
        source: "query" as const,
        property: `p${i}`,
        operator: "exists" as const,
      }));
      const res = updateScenarioSchema.safeParse({ conditions });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.conditions).toHaveLength(20);
      }
    });

    it("enforces aggregate condition serialized bytes limit of 256 KiB", () => {
      const exact64KiB = "x".repeat(65534);
      const conditions = [
        {
          source: "body" as const,
          property: "c1",
          operator: "equals" as const,
          value: exact64KiB,
        },
        {
          source: "body" as const,
          property: "c2",
          operator: "equals" as const,
          value: exact64KiB,
        },
        {
          source: "body" as const,
          property: "c3",
          operator: "equals" as const,
          value: exact64KiB,
        },
        {
          source: "body" as const,
          property: "c4",
          operator: "equals" as const,
          value: exact64KiB,
        },
        {
          source: "body" as const,
          property: "c5",
          operator: "equals" as const,
          value: "x",
        },
      ];
      const res = updateScenarioSchema.safeParse({ conditions });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(
          res.error.issues.some((issue) =>
            issue.message.includes(
              "Aggregate condition values cannot exceed 256 KiB",
            ),
          ),
        ).toBe(true);
      }
    });
  });

  describe("Response headers validation schema and creation defaults preservation", () => {
    it("responseHeadersSchema accepts null", () => {
      expect(responseHeadersSchema.safeParse(null).success).toBe(true);
    });

    it("responseHeadersSchema accepts valid header records", () => {
      const res = responseHeadersSchema.safeParse({
        "content-type": "application/json",
        "x-api-version": "2.0",
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data).toEqual({
          "content-type": "application/json",
          "x-api-version": "2.0",
        });
      }
    });

    it("responseHeadersSchema rejects invalid header names or values", () => {
      expect(
        responseHeadersSchema.safeParse({ "bad header": "val" }).success,
      ).toBe(false);
      expect(
        responseHeadersSchema.safeParse({ "header:bad": "val" }).success,
      ).toBe(false);
      expect(
        responseHeadersSchema.safeParse({ "valid-name": 123 }).success,
      ).toBe(false);
      expect(
        responseHeadersSchema.safeParse({ "valid-name": "bad\x01ctrl" })
          .success,
      ).toBe(false);
    });

    it("responseHeadersSchema rejects duplicate header names case-insensitively", () => {
      expect(
        responseHeadersSchema.safeParse({
          "X-Custom": "val1",
          "x-custom": "val2",
        }).success,
      ).toBe(false);
    });

    it("verifies createScenarioSchema preserves approved defaults when optional fields are omitted", () => {
      const res = createScenarioSchema.safeParse({
        name: "test-scenario",
        priority: 10,
        conditions: [
          { source: "header", property: "auth", operator: "exists" },
        ],
      });
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.data.statusCode).toBe(200);
        expect(res.data.responseBody).toBeNull();
        expect(res.data.responseHeaders).toBeNull();
        expect(res.data.delayMs).toBe(0);
        expect(res.data.failureType).toBeNull();
      }
    });

    it("rejects path_param in createConditionSchema, createScenarioSchema, and updateScenarioSchema with an actionable error", () => {
      const condRes = createConditionSchema.safeParse({
        source: "path_param",
        property: "id",
        operator: "equals",
        value: "42",
      });
      expect(condRes.success).toBe(false);
      if (!condRes.success) {
        expect(condRes.error.issues[0]?.message).toBe(
          'Condition source "path_param" is not currently supported. Supported sources are: query, body, header',
        );
      }

      const createRes = createScenarioSchema.safeParse({
        name: "path-param-scenario",
        priority: 10,
        conditions: [
          { source: "path_param", property: "id", operator: "exists" },
        ],
      });
      expect(createRes.success).toBe(false);
      if (!createRes.success) {
        expect(createRes.error.issues[0]?.message).toContain("path_param");
        expect(createRes.error.issues[0]?.message).toContain(
          "not currently supported",
        );
      }

      const updateRes = updateScenarioSchema.safeParse({
        conditions: [
          { source: "path_param", property: "id", operator: "not_exists" },
        ],
      });
      expect(updateRes.success).toBe(false);
      if (!updateRes.success) {
        expect(updateRes.error.issues[0]?.message).toContain("path_param");
        expect(updateRes.error.issues[0]?.message).toContain(
          "not currently supported",
        );
      }
    });
  });
});
