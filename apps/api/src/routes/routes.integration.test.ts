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
  requestHistory,
  routes,
  scenarioConditions,
  scenarios,
  user,
} from "../db/schema.js";
import {
  DEFAULT_SCENARIO_RESPONSE_BODY,
  DEFAULT_SCENARIO_RESPONSE_HEADERS,
  isRouteUniqueViolation,
  PG_UNIQUE_VIOLATION_CODE,
  ROUTES_UNIQUE_CONSTRAINT,
} from "./routes.router.js";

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

async function waitForLockBlocker({
  observer,
  blockingPid,
  expectedQueryPattern,
  timeoutMs = 5000,
  pollIntervalMs = 10,
}: {
  observer: { query: (text: string, params: unknown[]) => Promise<{ rows: any[] }> };
  blockingPid: number;
  expectedQueryPattern?: RegExp;
  timeoutMs?: number;
  pollIntervalMs?: number;
}): Promise<LockWaitInfo> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const res = await observer.query(
      `
      SELECT 
        pid,
        wait_event_type AS "waitEventType",
        wait_event AS "waitEvent",
        pg_blocking_pids(pid) AS "blockingPids",
        query
      FROM pg_stat_activity
      WHERE $1 = ANY(pg_blocking_pids(pid))
        AND wait_event_type = 'Lock'
      `,
      [blockingPid],
    );

    if (res.rows.length > 0) {
      if (expectedQueryPattern) {
        const matching = res.rows.find(
          (row) =>
            typeof row.query === "string" && expectedQueryPattern.test(row.query),
        );
        if (matching) {
          return matching as LockWaitInfo;
        }
      } else {
        return res.rows[0] as LockWaitInfo;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for session blocked by PID ${blockingPid}`,
  );
}

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase(
  "Route Creation Endpoint (POST /api/projects/:projectId/endpoints/:endpointId/routes)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // Primary test user
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let endpointAId: string;

    // Secondary project under User A for project-mismatch testing
    let projectA2Id: string;

    // Secondary test user for ownership isolation testing
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-routes-integration-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `route-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Register User B
      const userBEmail = `route-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects invalid session cookie with HTTP 401", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", "better-auth.session_token=invalid-cookie-token")
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });
    });

    describe("Parameters", () => {
      it("rejects invalid project UUID with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/not-a-uuid/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toMatch(/Invalid project ID format/i);
      });

      it("rejects invalid endpoint UUID with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/not-a-uuid/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toMatch(/Invalid endpoint ID format/i);
      });
    });

    describe("Authorization & Scoping", () => {
      const nonExistentId = "00000000-0000-0000-0000-000000000000";

      it("returns HTTP 404 for nonexistent project", async () => {
        const res = await request(app)
          .post(`/api/projects/${nonExistentId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns HTTP 404 for nonexistent endpoint", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${nonExistentId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns HTTP 404 when project belongs to another user (foreign project)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userBCookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns HTTP 404 when endpoint belongs to another user (cross-user endpoint)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectBId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userBCookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns HTTP 404 when endpoint belongs to a different project of same user", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectA2Id}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/test" });

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });
    });

    describe("Validation", () => {
      it.each(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])(
        "accepts valid HTTP method %s",
        async (method) => {
          const res = await request(app)
            .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
            .set("Cookie", userACookie)
            .send({ method, path: `/method-test-${method.toLowerCase()}` });

          expect(res.status).toBe(201);
          expect(res.body.route.method).toBe(method);
        },
      );

      it("rejects unsupported HTTP methods with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "CONNECT", path: "/unsupported" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects lowercase HTTP method with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "get", path: "/lowercase" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects missing method with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ path: "/missing-method" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects missing path with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects non-string path types with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: 12345 });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects malformed percent-encoding with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/users/%ZZ" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toMatch(/Malformed percent-encoding/i);
      });

      it("rejects encoded control characters with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/users/%00" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toMatch(/control characters/i);
      });

      it("rejects path missing leading slash with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "no-leading-slash" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
        expect(res.body.message).toMatch(/must begin with '\/'/i);
      });

      it("rejects unknown properties with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/valid", unexpectedField: "value" });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects client-supplied isEnabled with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/valid", isEnabled: false });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });

      it("rejects server-managed properties (id, createdAt) with HTTP 400", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({
            method: "GET",
            path: "/valid",
            id: "00000000-0000-0000-0000-000000000000",
          });

        expect(res.status).toBe(400);
        expect(res.body.error).toBe("Bad Request");
      });
    });

    describe("Successful Creation & Normalization", () => {
      it("creates a route with exact response shape and defaults", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/api/v1/orders" });

        expect(res.status).toBe(201);
        expect(res.body).toHaveProperty("route");
        const { route } = res.body;

        expect(route).toMatchObject({
          endpointId: endpointAId,
          method: "GET",
          path: "/api/v1/orders",
          isEnabled: true,
        });
        expect(typeof route.id).toBe("string");
        expect(typeof route.createdAt).toBe("string");
        expect(typeof route.updatedAt).toBe("string");

        // Verify in database
        const [persisted] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, route.id));

        expect(persisted).toBeDefined();
        expect(persisted.endpointId).toBe(endpointAId);
        expect(persisted.method).toBe("GET");
        expect(persisted.path).toBe("/api/v1/orders");
        expect(persisted.isEnabled).toBe(true);
      });

      it("normalizes path before persistence (collapsing slashes & stripping trailing)", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "///items////subitems///" });

        expect(res.status).toBe(201);
        expect(res.body.route.path).toBe("/items/subitems");

        const [persisted] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, res.body.route.id));
        expect(persisted.path).toBe("/items/subitems");
      });

      it("strips query string from path during persistence", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "PUT", path: "/inventory/stock?category=books&limit=5" });

        expect(res.status).toBe(201);
        expect(res.body.route.path).toBe("/inventory/stock");

        const [persisted] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, res.body.route.id));
        expect(persisted.path).toBe("/inventory/stock");
      });

      it("preserves encoded slash boundaries as %2F in path", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/files/%2fdocument-123" });

        expect(res.status).toBe(201);
        expect(res.body.route.path).toBe("/files/%2Fdocument-123");

        const [persisted] = await connection.db
          .select()
          .from(routes)
          .where(eq(routes.id, res.body.route.id));
        expect(persisted.path).toBe("/files/%2Fdocument-123");
      });

      it("perserves root path '/'", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/" });

        expect(res.status).toBe(201);
        expect(res.body.route.path).toBe("/");
      });
    });

    describe("Default Scenario", () => {
      it("creates exactly one default scenario with approved configuration", async () => {
        const res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "PATCH", path: "/scenario-test" });

        expect(res.status).toBe(201);
        const routeId = res.body.route.id;

        // Query scenarios directly from PostgreSQL
        const routeScenarios = await connection.db
          .select()
          .from(scenarios)
          .where(eq(scenarios.routeId, routeId));

        expect(routeScenarios.length).toBe(1);
        const defaultScenario = routeScenarios[0];

        expect(defaultScenario).toMatchObject({
          routeId,
          name: "success",
          isDefault: true,
          priority: null,
          statusCode: 200,
          responseBody: DEFAULT_SCENARIO_RESPONSE_BODY,
          responseHeaders: DEFAULT_SCENARIO_RESPONSE_HEADERS,
          delayMs: 0,
          failureType: null,
        });
        expect(typeof defaultScenario.id).toBe("string");
        expect(defaultScenario.createdAt).toBeInstanceOf(Date);
        expect(defaultScenario.updatedAt).toBeInstanceOf(Date);

        // Verify the newly created route immediately serves HTTP 200 JSON from /mock
        const [endpointRow] = await connection.db
          .select({ publicId: endpoints.publicId })
          .from(endpoints)
          .where(eq(endpoints.id, endpointAId));
        expect(endpointRow).toBeDefined();

        const mockRes = await request(app).patch(
          `/mock/${endpointRow!.publicId}/scenario-test`,
        );
        expect(mockRes.status).toBe(200);
        expect(mockRes.headers["content-type"]).toMatch(/application\/json/i);
        expect(mockRes.text).toBe(DEFAULT_SCENARIO_RESPONSE_BODY);
        expect(mockRes.body).toEqual({
          ok: true,
          message: "Mock endpoint is ready",
          data: {
            id: 1,
            name: "Example resource",
          },
        });
      });
    });

    describe("Duplicate Route Handling", () => {
      it("returns HTTP 409 Conflict when creating duplicate route on same endpoint", async () => {
        const first = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/duplicate-test" });

        expect(first.status).toBe(201);

        const duplicate = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/duplicate-test" });

        expect(duplicate.status).toBe(409);
        expect(duplicate.body).toEqual({
          error: "Conflict",
          message: "Route already exists for this method and path",
        });
      });

      it("identifies normalized duplicate path as duplicate (e.g. trailing slash variations)", async () => {
        const first = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/duplicate-norm" });

        expect(first.status).toBe(201);

        const duplicate = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "///duplicate-norm///?filter=1" });

        expect(duplicate.status).toBe(409);
        expect(duplicate.body).toEqual({
          error: "Conflict",
          message: "Route already exists for this method and path",
        });
      });

      it("allows same path with different HTTP method on same endpoint", async () => {
        const resGet = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/multi-verb" });
        expect(resGet.status).toBe(201);

        const resPost = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/multi-verb" });
        expect(resPost.status).toBe(201);

        const resDelete = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "DELETE", path: "/multi-verb" });
        expect(resDelete.status).toBe(201);
      });

      it("allows same method and path on a different endpoint", async () => {
        // Create second endpoint under Project A
        const ep2Res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Endpoint Alpha 2" });
        expect(ep2Res.status).toBe(201);
        const endpoint2Id = ep2Res.body.endpoint.id;

        const res1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/shared-path" });
        expect(res1.status).toBe(201);

        const res2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpoint2Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/shared-path" });
        expect(res2.status).toBe(201);
      });

      it("helper correctly identifies PostgreSQL 23505 routes_endpoint_method_path_unique error", () => {
        const matchingError = {
          code: PG_UNIQUE_VIOLATION_CODE,
          constraint: ROUTES_UNIQUE_CONSTRAINT,
        };
        expect(isRouteUniqueViolation(matchingError)).toBe(true);

        const matchingNested = {
          cause: {
            code: PG_UNIQUE_VIOLATION_CODE,
            constraint: ROUTES_UNIQUE_CONSTRAINT,
          },
        };
        expect(isRouteUniqueViolation(matchingNested)).toBe(true);

        const unrelatedConstraint = {
          code: PG_UNIQUE_VIOLATION_CODE,
          constraint: "some_other_unique_constraint",
        };
        expect(isRouteUniqueViolation(unrelatedConstraint)).toBe(false);

        const nonPgError = new Error("Connection failed");
        expect(isRouteUniqueViolation(nonPgError)).toBe(false);
      });
    });

    describe("Atomicity", () => {
      it("rolls back route creation if default scenario insertion fails", async () => {
        // Create an app instance with a spied database transaction where scenario insert fails
        const spiedDb = new Proxy(connection.db, {
          get(target, prop) {
            if (prop === "transaction") {
              return async (callback: any) => {
                return (target as any).transaction(async (tx: any) => {
                  const originalInsert = tx.insert.bind(tx);
                  const spiedTx = new Proxy(tx, {
                    get(t, p) {
                      if (p === "insert") {
                        return (table: any) => {
                          if (table === scenarios) {
                            throw new Error("Simulated scenario insert failure");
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

        const uniqueRollbackPath = `/rollback-atomic-test-${Date.now()}`;
        const res = await request(failingApp)
          .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: uniqueRollbackPath });

        expect(res.status).toBe(500);

        // Verify that the route was NOT persisted in PostgreSQL
        const foundRoutes = await connection.db
          .select()
          .from(routes)
          .where(
            and(
              eq(routes.endpointId, endpointAId),
              eq(routes.path, uniqueRollbackPath),
            ),
          );

        expect(foundRoutes.length).toBe(0);
      });
    });

    describe("Concurrency with Parent Deletion", () => {
      it("synchronizes with concurrent endpoint deletion and returns HTTP 404 when endpoint is deleted", async () => {
        // Create a fresh endpoint specifically for this concurrency test
        const freshEpRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Concurrent Deletion Endpoint" });
        expect(freshEpRes.status).toBe(201);
        const concurrentEpId = freshEpRes.body.endpoint.id;

        const deleteClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let creationPromise: Promise<unknown> | null = null;

        try {
          // Delete client begins transaction and deletes the endpoint row (exclusive lock)
          await deleteClient.query("BEGIN");
          await deleteClient.query(
            `DELETE FROM "endpoints" WHERE id = $1 AND project_id = $2`,
            [concurrentEpId, projectAId],
          );

          // Route creation request is dispatched via HTTP Supertest
          // Inside its transaction, SELECT ... FOR UPDATE will block waiting for deleteClient
          let creationFinished = false;
          let creationResponse: request.Response | null = null;
          creationPromise = request(app)
            .post(`/api/projects/${projectAId}/endpoints/${concurrentEpId}/routes`)
            .set("Cookie", userACookie)
            .send({ method: "GET", path: "/racing-route" })
            .then((res) => {
              creationFinished = true;
              creationResponse = res;
              return res;
            });

          // Wait until observer sees the route creation session blocked on deleteClient's PID
          const lockWait = await waitForLockBlocker({
            observer,
            blockingPid: getClientProcessId(deleteClient),
            expectedQueryPattern: /for update/i,
          });

          expect(lockWait.waitEventType).toBe("Lock");
          expect(lockWait.blockingPids).toContain(getClientProcessId(deleteClient));
          expect(creationFinished).toBe(false);

          // Delete client commits deletion
          await deleteClient.query("COMMIT");

          // Creation unblocks
          await creationPromise;
          expect(creationFinished).toBe(true);

          // Route creation must return generic 404
          expect(creationResponse).not.toBeNull();
          expect(creationResponse!.status).toBe(404);
          expect(creationResponse!.body).toEqual({
            error: "Not Found",
            message: "Resource not found",
          });

          // Verify no orphaned route exists
          const remainingRoutes = await connection.db
            .select()
            .from(routes)
            .where(eq(routes.endpointId, concurrentEpId));
          expect(remainingRoutes.length).toBe(0);
        } finally {
          await deleteClient.query("ROLLBACK").catch(() => {});
          if (creationPromise) {
            await creationPromise.catch(() => {});
          }
          deleteClient.release();
          observer.release();
        }
      });

      it("synchronizes with concurrent project deletion and returns HTTP 404 when project is deleted", async () => {
        // Create fresh project and endpoint for this test
        const freshProjRes = await request(app)
          .post("/api/projects")
          .set("Cookie", userACookie)
          .send({ name: "Concurrent Project Deletion" });
        expect(freshProjRes.status).toBe(201);
        const concurrentProjId = freshProjRes.body.project.id;

        const freshEpRes = await request(app)
          .post(`/api/projects/${concurrentProjId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Endpoint In Project Being Deleted" });
        expect(freshEpRes.status).toBe(201);
        const concurrentEpId = freshEpRes.body.endpoint.id;

        const deleteClient = await connection.pool.connect();
        const observer = await connection.pool.connect();
        let creationPromise: Promise<unknown> | null = null;

        try {
          // Delete client begins transaction and deletes the project row
          await deleteClient.query("BEGIN");
          await deleteClient.query(
            `DELETE FROM "projects" WHERE id = $1 AND owner_id = $2`,
            [concurrentProjId, userAId],
          );

          let creationFinished = false;
          let creationResponse: request.Response | null = null;
          creationPromise = request(app)
            .post(`/api/projects/${concurrentProjId}/endpoints/${concurrentEpId}/routes`)
            .set("Cookie", userACookie)
            .send({ method: "POST", path: "/route-in-deleted-project" })
            .then((res) => {
              creationFinished = true;
              creationResponse = res;
              return res;
            });

          const lockWait = await waitForLockBlocker({
            observer,
            blockingPid: getClientProcessId(deleteClient),
            expectedQueryPattern: /for update/i,
          });

          expect(lockWait.waitEventType).toBe("Lock");
          expect(lockWait.blockingPids).toContain(getClientProcessId(deleteClient));
          expect(creationFinished).toBe(false);

          await deleteClient.query("COMMIT");

          await creationPromise;
          expect(creationFinished).toBe(true);

          expect(creationResponse).not.toBeNull();
          expect(creationResponse!.status).toBe(404);
          expect(creationResponse!.body).toEqual({
            error: "Not Found",
            message: "Resource not found",
          });

          const remainingRoutes = await connection.db
            .select()
            .from(routes)
            .where(eq(routes.endpointId, concurrentEpId));
          expect(remainingRoutes.length).toBe(0);
        } finally {
          await deleteClient.query("ROLLBACK").catch(() => {});
          if (creationPromise) {
            await creationPromise.catch(() => {});
          }
          deleteClient.release();
          observer.release();
        }
      });
    });
  },
);

describeWithDatabase(
  "Route Listing Endpoint (GET /api/projects/:projectId/endpoints/:endpointId/routes)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // Primary test user
    let userAId: string;
    let userACookie: string;
    let projectAId: string;
    let projectA2Id: string;
    let endpointA1Id: string;
    let endpointA2Id: string;
    let endpointA3Id: string;
    let endpointEmptyId: string;

    // Secondary test user for ownership isolation testing
    let userBId: string;
    let userBCookie: string;
    let projectBId: string;
    let endpointBId: string;

    beforeAll(async () => {
      const url = getTestDatabaseUrl();
      connection = createDatabaseConnection(url);

      auth = createAuth(connection.db, {
        baseUrl: "http://localhost:3000",
        secret: "test-auth-secret-for-routes-listing-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `route-list-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project A2 under User A (for cross-project mismatch tests)
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A1 under Project A (will have routes)
      const epA1Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.endpoint.id;

      // Create Endpoint A2 under Project A (sibling endpoint for cross-endpoint isolation)
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2 (Sibling)" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Endpoint A3 under Project A2 (for cross-project mismatch tests)
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3 (Other Project)" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.endpoint.id;

      // Create Endpoint Empty under Project A (will remain with 0 routes)
      const epEmptyRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Empty" });
      expect(epEmptyRes.status).toBe(201);
      endpointEmptyId = epEmptyRes.body.endpoint.id;

      // Register User B
      const userBEmail = `route-list-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
          `/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`,
        );

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });

      it("rejects request with invalid session token with HTTP 401", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", "better-auth.session_token=invalid-token-value");

        expect(res.status).toBe(401);
        expect(res.body).toEqual({
          error: "Unauthorized",
          message: "Authentication required",
        });
      });
    });

    describe("Parameter Validation", () => {
      it("rejects malformed project UUID with HTTP 400", async () => {
        const res = await request(app)
          .get(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Invalid project ID format",
          details: expect.arrayContaining([
            expect.objectContaining({
              message: "Invalid project ID format",
            }),
          ]),
        });
      });

      it("rejects malformed endpoint UUID with HTTP 400", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/not-a-valid-uuid/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(400);
        expect(res.body).toEqual({
          error: "Bad Request",
          message: "Invalid endpoint ID format",
          details: expect.arrayContaining([
            expect.objectContaining({
              message: "Invalid endpoint ID format",
            }),
          ]),
        });
      });
    });

    describe("Ownership Isolation and Not-Found Masking", () => {
      it("returns generic HTTP 404 for nonexistent project", async () => {
        const nonexistentProjectId = crypto.randomUUID();
        const res = await request(app)
          .get(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns identical generic HTTP 404 for foreign-owned project", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectBId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic HTTP 404 for nonexistent endpoint", async () => {
        const nonexistentEndpointId = crypto.randomUUID();
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${nonexistentEndpointId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic HTTP 404 for endpoint belonging to another project of same user", async () => {
        // endpointA3Id belongs to projectA2Id, not projectAId
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA3Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });

      it("returns generic HTTP 404 for endpoint belonging to another user", async () => {
        // endpointBId belongs to User B, requested with User A's session and projectAId
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointBId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Resource not found",
        });
      });
    });

    describe("Collection Retrieval and Empty Collection", () => {
      it("returns HTTP 200 with { routes: [] } for an existing endpoint with no routes", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointEmptyId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          routes: [],
          pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
        });
      });

      it("returns HTTP 200 with multiple routes for an endpoint with routes", async () => {
        // Create 3 routes under endpointA1Id
        const r1 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/users" });
        expect(r1.status).toBe(201);

        const r2 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "POST", path: "/users" });
        expect(r2.status).toBe(201);

        const r3 = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/items" });
        expect(r3.status).toBe(201);

        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body.routes)).toBe(true);
        expect(res.body.routes.length).toBe(3);
      });
    });

    describe("Projection and Field Types", () => {
      it("projects exactly the seven permitted fields with correct types", async () => {
        // Create a route under endpointA1Id so this test is completely independent
        const createRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "PUT", path: "/projection-test-route" });
        expect(createRes.status).toBe(201);

        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.routes.length).toBeGreaterThanOrEqual(1);

        for (const routeItem of res.body.routes) {
          expect(Object.keys(routeItem).sort()).toEqual([
            "createdAt",
            "endpointId",
            "id",
            "isEnabled",
            "method",
            "path",
            "updatedAt",
          ]);

          expect(typeof routeItem.id).toBe("string");
          expect(routeItem.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
          );
          expect(routeItem.endpointId).toBe(endpointA1Id);
          expect([
            "GET",
            "POST",
            "PUT",
            "PATCH",
            "DELETE",
            "HEAD",
            "OPTIONS",
          ]).toContain(routeItem.method);
          expect(routeItem.path.startsWith("/")).toBe(true);
          expect(typeof routeItem.isEnabled).toBe("boolean");
          expect(new Date(routeItem.createdAt).toISOString()).toBe(
            routeItem.createdAt,
          );
          expect(new Date(routeItem.updatedAt).toISOString()).toBe(
            routeItem.updatedAt,
          );
        }
      });
    });

    describe("Ordering and Tie-Breaking", () => {
      it("orders routes by createdAt DESC", async () => {
        // Create a fresh endpoint dedicated to timestamp ordering
        const orderEpRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Endpoint For Timestamp Ordering" });
        expect(orderEpRes.status).toBe(201);
        const orderEpId = orderEpRes.body.endpoint.id;

        const t1 = new Date("2026-01-01T00:00:00.000Z");
        const t2 = new Date("2026-02-01T00:00:00.000Z");
        const t3 = new Date("2026-03-01T00:00:00.000Z");

        const [r1, r2, r3] = await connection.db
          .insert(routes)
          .values([
            {
              endpointId: orderEpId,
              method: "GET",
              path: "/oldest",
              createdAt: t1,
              updatedAt: t1,
            },
            {
              endpointId: orderEpId,
              method: "GET",
              path: "/middle",
              createdAt: t2,
              updatedAt: t2,
            },
            {
              endpointId: orderEpId,
              method: "GET",
              path: "/newest",
              createdAt: t3,
              updatedAt: t3,
            },
          ])
          .returning();

        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${orderEpId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.routes.length).toBe(3);
        expect(res.body.routes.map((r: { id: string }) => r.id)).toEqual([
          r3.id,
          r2.id,
          r1.id,
        ]);
      });

      it("breaks createdAt ties deterministically using id DESC", async () => {
        // Create a fresh endpoint dedicated to tie-breaking
        const tieEpRes = await request(app)
          .post(`/api/projects/${projectAId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Endpoint For Tie Breaking" });
        expect(tieEpRes.status).toBe(201);
        const tieEpId = tieEpRes.body.endpoint.id;

        const fixedTimestamp = new Date("2026-06-15T12:00:00.000Z");
        const inserted = await connection.db
          .insert(routes)
          .values([
            {
              endpointId: tieEpId,
              method: "GET",
              path: "/tie-route-alpha",
              createdAt: fixedTimestamp,
              updatedAt: fixedTimestamp,
            },
            {
              endpointId: tieEpId,
              method: "POST",
              path: "/tie-route-beta",
              createdAt: fixedTimestamp,
              updatedAt: fixedTimestamp,
            },
            {
              endpointId: tieEpId,
              method: "DELETE",
              path: "/tie-route-gamma",
              createdAt: fixedTimestamp,
              updatedAt: fixedTimestamp,
            },
          ])
          .returning();

        expect(inserted.length).toBe(3);

        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${tieEpId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body.routes.length).toBe(3);

        const expectedIds = inserted
          .map((r) => r.id)
          .sort((a, b) => b.localeCompare(a));

        const actualIds = res.body.routes.map((r: { id: string }) => r.id);
        expect(actualIds).toEqual(expectedIds);
      });
    });

    describe("Cross-Resource Exclusion", () => {
      it("excludes routes belonging to sibling endpoints and foreign projects/users", async () => {
        // Seed a route under endpointA1Id
        const rA1Res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "PATCH", path: "/route-under-endpoint-a1" });
        expect(rA1Res.status).toBe(201);

        // Seed a route under sibling endpointA2Id
        const rA2Res = await request(app)
          .post(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/route-under-sibling-endpoint-a2" });
        expect(rA2Res.status).toBe(201);

        // Seed a route under endpointA3Id (another project owned by User A)
        const rA3Res = await request(app)
          .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes`)
          .set("Cookie", userACookie)
          .send({ method: "GET", path: "/route-under-endpoint-a3-other-project" });
        expect(rA3Res.status).toBe(201);

        // Seed a route under User B's endpointBId
        const rBRes = await request(app)
          .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
          .set("Cookie", userBCookie)
          .send({ method: "GET", path: "/route-under-foreign-endpoint-b" });
        expect(rBRes.status).toBe(201);

        // Query endpointA1Id: must contain its own route, but strictly exclude sibling, foreign user, and other project of User A
        const listA1 = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);
        expect(listA1.status).toBe(200);
        const pathsA1 = listA1.body.routes.map((r: { path: string }) => r.path);
        expect(pathsA1).toContain("/route-under-endpoint-a1");
        expect(pathsA1).not.toContain("/route-under-sibling-endpoint-a2");
        expect(pathsA1).not.toContain("/route-under-endpoint-a3-other-project");
        expect(pathsA1).not.toContain("/route-under-foreign-endpoint-b");

        // Query sibling endpointA2Id: must contain its own route, but strictly exclude endpointA1Id, foreign, and other project
        const listA2 = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/routes`)
          .set("Cookie", userACookie);
        expect(listA2.status).toBe(200);
        const pathsA2 = listA2.body.routes.map((r: { path: string }) => r.path);
        expect(pathsA2).toContain("/route-under-sibling-endpoint-a2");
        expect(pathsA2).not.toContain("/route-under-endpoint-a1");
        expect(pathsA2).not.toContain("/route-under-endpoint-a3-other-project");
        expect(pathsA2).not.toContain("/route-under-foreign-endpoint-b");
      });
    });
  },
);

describeWithDatabase(
  "Route Retrieval Endpoint (GET /api/projects/:projectId/endpoints/:endpointId/routes/:routeId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // User A
    let userAId: string;
    let userACookie: string;
    let projectA1Id: string;
    let endpointA1Id: string;
    let routeA1Id: string;

    // Sibling endpoint under Project A1
    let endpointA2Id: string;
    let routeA2Id: string;

    // Secondary project under User A
    let projectA2Id: string;
    let endpointA3Id: string;
    let routeA3Id: string;

    // User B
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
        secret: "test-auth-secret-for-routes-retrieval-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `route-get-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project A1 for User A
      const projA1Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 1" });
      expect(projA1Res.status).toBe(201);
      projectA1Id = projA1Res.body.project.id;

      // Create Endpoint A1 under Project A1
      const epA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.endpoint.id;

      // Create Route A1 under Endpoint A1
      const rA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/users" });
      expect(rA1Res.status).toBe(201);
      routeA1Id = rA1Res.body.route.id;

      // Create Endpoint A2 (sibling) under Project A1
      const epA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2 (Sibling)" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Route A2 under Endpoint A2
      const rA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/api/posts" });
      expect(rA2Res.status).toBe(201);
      routeA2Id = rA2Res.body.route.id;

      // Create Project A2 for User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A3 under Project A2
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.endpoint.id;

      // Create Route A3 under Endpoint A3
      const rA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/comments" });
      expect(rA3Res.status).toBe(201);
      routeA3Id = rA3Res.body.route.id;

      // Register User B
      const userBEmail = `route-get-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project B for User B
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
      const rBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/api/items" });
      expect(rBRes.status).toBe(201);
      routeBId = rBRes.body.route.id;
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

    it("1. successfully retrieves an existing route", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        route: {
          id: routeA1Id,
          endpointId: endpointA1Id,
          method: "GET",
          path: "/api/users",
          isEnabled: true,
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
        },
      });
    });

    it("2. rejects request with missing session cookie with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", "better-auth.session_token=invalid-token-12345");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("4. rejects malformed project UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("5. rejects malformed endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("6. rejects malformed route UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/not-a-valid-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid route ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("7. returns generic HTTP 404 for nonexistent project", async () => {
      const nonexistentProjectId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("8. returns identical generic HTTP 404 for foreign-owned project", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("9. returns generic HTTP 404 for nonexistent endpoint", async () => {
      const nonexistentEndpointId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("10. returns generic HTTP 404 for endpoint belonging to another project", async () => {
      // endpointA3Id belongs to projectA2Id, queried under projectA1Id
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA3Id}/routes/${routeA3Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("11. returns generic HTTP 404 for nonexistent route", async () => {
      const nonexistentRouteId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${nonexistentRouteId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("12. returns generic HTTP 404 for route belonging to another endpoint", async () => {
      // routeA2Id belongs to endpointA2Id, queried under endpointA1Id
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA2Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("13. returns generic HTTP 404 for route belonging to another project", async () => {
      // routeA3Id belongs to endpointA3Id under projectA2Id, queried under projectA1Id and endpointA1Id
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA3Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("14. returns generic HTTP 404 for route owned by another user", async () => {
      // routeBId is owned by userB, queried by userA under userA's project and endpoint
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("15. returns exact seven-field response projection and validates field types", async () => {
      // Create dedicated route for independent type assertions
      const customRouteRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "PATCH", path: "/api/dedicated-projection-test" });
      expect(customRouteRes.status).toBe(201);
      const customRouteId = customRouteRes.body.route.id;

      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${customRouteId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(["route"]);

      const r = res.body.route;
      const keys = Object.keys(r).sort();
      expect(keys).toEqual([
        "createdAt",
        "endpointId",
        "id",
        "isEnabled",
        "method",
        "path",
        "updatedAt",
      ]);

      expect(typeof r.id).toBe("string");
      expect(typeof r.endpointId).toBe("string");
      expect(typeof r.method).toBe("string");
      expect(typeof r.path).toBe("string");
      expect(typeof r.isEnabled).toBe("boolean");
      expect(typeof r.createdAt).toBe("string");
      expect(typeof r.updatedAt).toBe("string");

      expect(r.id).toBe(customRouteId);
      expect(r.endpointId).toBe(endpointA1Id);
      expect(r.method).toBe("PATCH");
      expect(r.path).toBe("/api/dedicated-projection-test");
      expect(r.isEnabled).toBe(true);
      expect(Number.isNaN(Date.parse(r.createdAt))).toBe(false);
      expect(Number.isNaN(Date.parse(r.updatedAt))).toBe(false);

      // Verify server-managed or internal fields are strictly omitted
      expect((r as any).projectId).toBeUndefined();
      expect((r as any).ownerId).toBeUndefined();
      expect((r as any).scenarios).toBeUndefined();
      expect((r as any).priority).toBeUndefined();
      expect((r as any).statusCode).toBeUndefined();
      expect((r as any).responseBody).toBeUndefined();
    });

    it("16. performs read-only retrieval without modifying database state", async () => {
      // Query database record directly before retrieval
      const [beforeRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(beforeRoute).toBeDefined();

      const beforeScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, routeA1Id));
      expect(beforeScenarios).toHaveLength(1);
      expect(beforeScenarios[0]).toMatchObject({
        routeId: routeA1Id,
        name: "success",
        isDefault: true,
        priority: null,
        statusCode: 200,
        responseBody: DEFAULT_SCENARIO_RESPONSE_BODY,
        responseHeaders: DEFAULT_SCENARIO_RESPONSE_HEADERS,
        delayMs: 0,
        failureType: null,
      });

      // Execute GET request
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);
      expect(res.status).toBe(200);

      // Query database record directly after retrieval
      const [afterRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(afterRoute).toBeDefined();

      const afterScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, routeA1Id));

      expect(afterRoute.id).toBe(beforeRoute.id);
      expect(afterRoute.endpointId).toBe(beforeRoute.endpointId);
      expect(afterRoute.method).toBe(beforeRoute.method);
      expect(afterRoute.path).toBe(beforeRoute.path);
      expect(afterRoute.isEnabled).toBe(beforeRoute.isEnabled);
      expect(afterRoute.createdAt.getTime()).toBe(beforeRoute.createdAt.getTime());
      expect(afterRoute.updatedAt.getTime()).toBe(beforeRoute.updatedAt.getTime());

      expect(afterScenarios).toEqual(beforeScenarios);
    });
  },
);

describeWithDatabase(
  "Route Updating Endpoint (PATCH /api/projects/:projectId/endpoints/:endpointId/routes/:routeId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // User A fixtures
    let userAId: string;
    let userACookie: string;
    let projectA1Id: string;
    let endpointA1Id: string;
    let routeA1Id: string;
    let routeA2Id: string;

    // Sibling endpoint under Project A1
    let endpointA2Id: string;
    let routeA2SiblingId: string;

    // Secondary project under User A
    let projectA2Id: string;
    let endpointA3Id: string;
    let routeA3Id: string;

    // User B fixtures (for ownership isolation)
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
        secret: "test-auth-secret-for-routes-updating-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `route-update-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project A1 for User A
      const projA1Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Update A1" });
      expect(projA1Res.status).toBe(201);
      projectA1Id = projA1Res.body.project.id;

      // Create Endpoint A1 under Project A1
      const epA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Update A1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.endpoint.id;

      // Create Route A1 (GET /api/users) under Endpoint A1
      const rA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/users" });
      expect(rA1Res.status).toBe(201);
      routeA1Id = rA1Res.body.route.id;

      // Create Route A2 (POST /api/items) under Endpoint A1 for duplicate testing
      const rA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/api/items" });
      expect(rA2Res.status).toBe(201);
      routeA2Id = rA2Res.body.route.id;

      // Create Endpoint A2 (sibling) under Project A1
      const epA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Update A2 (Sibling)" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Create Route A2_sibling (GET /api/orders) under Endpoint A2
      const rA2SibRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/orders" });
      expect(rA2SibRes.status).toBe(201);
      routeA2SiblingId = rA2SibRes.body.route.id;

      // Create Project A2 for User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Update A2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Create Endpoint A3 under Project A2
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Update A3" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.endpoint.id;

      // Create Route A3 (GET /api/catalog) under Endpoint A3
      const rA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/catalog" });
      expect(rA3Res.status).toBe(201);
      routeA3Id = rA3Res.body.route.id;

      // Register User B
      const userBEmail = `route-update-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Create Project B for User B
      const projBRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Project Update Beta" });
      expect(projBRes.status).toBe(201);
      projectBId = projBRes.body.project.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Update Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Create Route B (GET /api/users) under Endpoint B
      const rBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/api/users" });
      expect(rBRes.status).toBe(201);
      routeBId = rBRes.body.route.id;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
        await connection.pool.end();
      }
    });

    // 1. Authentication failures
    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .send({ isEnabled: false });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", "better-auth.session_token=definitely-invalid-session-token")
        .send({ isEnabled: false });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    // 2. Invalid UUID parameters
    it("3. rejects malformed projectId with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/not-a-uuid/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
    });

    it("4. rejects malformed endpointId with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
    });

    it("5. rejects malformed routeId with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/not-a-valid-uuid`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid route ID format");
    });

    // 3. Request body structure, empty payloads, and unexpected properties
    it("6. rejects empty JSON body with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("At least one field (method, path, or isEnabled) must be provided");
    });

    it("7. rejects request with unknown/extraneous properties with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({
          isEnabled: false,
          unknownProperty: "unexpected",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("8. rejects server-managed or immutable fields (id, endpointId, createdAt, updatedAt) with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({
          isEnabled: false,
          id: "00000000-0000-0000-0000-000000000000",
          endpointId: "00000000-0000-0000-0000-000000000000",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    // 4. Invalid field values & database preservation after failed updates
    it("9. rejects invalid HTTP method (unsupported verb or lowercase) with HTTP 400", async () => {
      const resUnsupported = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ method: "CONNECT" });

      expect(resUnsupported.status).toBe(400);
      expect(resUnsupported.body.error).toBe("Bad Request");

      const resLowercase = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ method: "get" });

      expect(resLowercase.status).toBe(400);
      expect(resLowercase.body.error).toBe("Bad Request");
    });

    it("10. rejects non-boolean isEnabled (string, number, null) with HTTP 400", async () => {
      const resString = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: "false" });

      expect(resString.status).toBe(400);
      expect(resString.body.error).toBe("Bad Request");

      const resNumber = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: 0 });

      expect(resNumber.status).toBe(400);
      expect(resNumber.body.error).toBe("Bad Request");

      const resNull = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: null });

      expect(resNull.status).toBe(400);
      expect(resNull.body.error).toBe("Bad Request");
    });

    it("11. rejects invalid path (non-string, missing leading slash, empty, malformed percent-encoding) with HTTP 400", async () => {
      const resNonString = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ path: 12345 });

      expect(resNonString.status).toBe(400);
      expect(resNonString.body.error).toBe("Bad Request");

      const resNoLeadingSlash = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ path: "missing-leading-slash" });

      expect(resNoLeadingSlash.status).toBe(400);
      expect(resNoLeadingSlash.body.error).toBe("Bad Request");

      const resEmpty = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ path: "" });

      expect(resEmpty.status).toBe(400);
      expect(resEmpty.body.error).toBe("Bad Request");

      const resMalformedPercent = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ path: "/api/invalid%ZZ" });

      expect(resMalformedPercent.status).toBe(400);
      expect(resMalformedPercent.body.error).toBe("Bad Request");
    });

    it("12. verifies database state remains unmodified after failed validation", async () => {
      const [beforeRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(beforeRoute).toBeDefined();

      const failedRes = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ path: "/bad%ZZ", isEnabled: "not-bool" });

      expect(failedRes.status).toBe(400);

      const [afterRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(afterRoute).toBeDefined();

      expect(afterRoute.method).toBe(beforeRoute.method);
      expect(afterRoute.path).toBe(beforeRoute.path);
      expect(afterRoute.isEnabled).toBe(beforeRoute.isEnabled);
      expect(afterRoute.updatedAt.getTime()).toBe(beforeRoute.updatedAt.getTime());
    });

    // 5. Generic 404 ownership and resource masking
    it("13. returns generic 404 for nonexistent project UUID", async () => {
      const nonexistentProjectId = crypto.randomUUID();
      const res = await request(app)
        .patch(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("14. returns generic 404 for foreign-owned project (User B's project)", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectBId}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("15. returns generic 404 for nonexistent endpoint UUID or endpoint of another project", async () => {
      const nonexistentEndpointId = crypto.randomUUID();
      const resNonexistent = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(resNonexistent.status).toBe(404);
      expect(resNonexistent.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Endpoint A3 belongs to Project A2, not Project A1
      const resMismatch = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA3Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(resMismatch.status).toBe(404);
      expect(resMismatch.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("16. returns generic 404 for foreign-owned endpoint (User B's endpoint)", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointBId}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("17. returns generic 404 for nonexistent route UUID or route of sibling endpoint", async () => {
      const nonexistentRouteId = crypto.randomUUID();
      const resNonexistent = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${nonexistentRouteId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(resNonexistent.status).toBe(404);
      expect(resNonexistent.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // routeA2SiblingId belongs to endpointA2Id, not endpointA1Id
      const resSibling = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA2SiblingId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(resSibling.status).toBe(404);
      expect(resSibling.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("18. returns generic 404 for foreign-owned route (User B's route)", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeBId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    // 6. Successful individual and combined updates
    it("19. successfully updates isEnabled (toggle from true to false and false to true)", async () => {
      // Toggle to false
      const res1 = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res1.status).toBe(200);
      expect(res1.body.route.isEnabled).toBe(false);

      // Verify in DB
      const [dbRoute1] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(dbRoute1.isEnabled).toBe(false);

      // Toggle back to true
      const res2 = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: true });

      expect(res2.status).toBe(200);
      expect(res2.body.route.isEnabled).toBe(true);

      const [dbRoute2] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(dbRoute2.isEnabled).toBe(true);
    });

    it("20. successfully updates path with automatic normalization (collapsing repeated slashes, removing trailing slash, normalizing hex to uppercase)", async () => {
      // Create dedicated route for path updating
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/path-norm-init" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ path: "///api//v2///%2fusers///" });

      expect(res.status).toBe(200);
      expect(res.body.route.path).toBe("/api/v2/%2Fusers");

      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(dbRoute.path).toBe("/api/v2/%2Fusers");
    });

    it("21. successfully updates method (e.g. GET -> PUT)", async () => {
      // Create dedicated route
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/method-test" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ method: "PUT" });

      expect(res.status).toBe(200);
      expect(res.body.route.method).toBe("PUT");
      expect(res.body.route.path).toBe("/api/method-test");

      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(dbRoute.method).toBe("PUT");
    });

    it("22. successfully updates all three fields simultaneously (method, path, isEnabled)", async () => {
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/multi-init" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({
          method: "DELETE",
          path: "//api//multi-updated//",
          isEnabled: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.route.method).toBe("DELETE");
      expect(res.body.route.path).toBe("/api/multi-updated");
      expect(res.body.route.isEnabled).toBe(false);

      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(dbRoute.method).toBe("DELETE");
      expect(dbRoute.path).toBe("/api/multi-updated");
      expect(dbRoute.isEnabled).toBe(false);
    });

    // 7. Exact response projection, timestamp advancement, and scenario preservation
    it("23. returns exact seven fields with correct types, strictly omitting internal/server fields", async () => {
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "PATCH", path: "/api/projection-route" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(200);
      expect(Object.keys(res.body)).toEqual(["route"]);

      const r = res.body.route;
      const sortedKeys = Object.keys(r).sort();
      expect(sortedKeys).toEqual([
        "createdAt",
        "endpointId",
        "id",
        "isEnabled",
        "method",
        "path",
        "updatedAt",
      ]);

      expect(typeof r.id).toBe("string");
      expect(typeof r.endpointId).toBe("string");
      expect(typeof r.method).toBe("string");
      expect(typeof r.path).toBe("string");
      expect(typeof r.isEnabled).toBe("boolean");
      expect(typeof r.createdAt).toBe("string");
      expect(typeof r.updatedAt).toBe("string");

      expect(r.id).toBe(testRouteId);
      expect(r.endpointId).toBe(endpointA1Id);
      expect(r.method).toBe("PATCH");
      expect(r.path).toBe("/api/projection-route");
      expect(r.isEnabled).toBe(false);
      expect(Number.isNaN(Date.parse(r.createdAt))).toBe(false);
      expect(Number.isNaN(Date.parse(r.updatedAt))).toBe(false);

      // Verify server-managed or internal fields are strictly omitted
      expect((r as any).projectId).toBeUndefined();
      expect((r as any).ownerId).toBeUndefined();
      expect((r as any).scenarios).toBeUndefined();
      expect((r as any).priority).toBeUndefined();
      expect((r as any).statusCode).toBeUndefined();
    });

    it("24. advances updatedAt while preserving id, endpointId, createdAt, and all existing scenarios", async () => {
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/scenario-preserve" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      // Query database record directly before update
      const [beforeRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(beforeRoute).toBeDefined();

      const beforeScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, testRouteId));
      expect(beforeScenarios).toHaveLength(1);
      expect(beforeScenarios[0]).toMatchObject({
        routeId: testRouteId,
        name: "success",
        isDefault: true,
        priority: null,
        statusCode: 200,
        responseBody: DEFAULT_SCENARIO_RESPONSE_BODY,
        responseHeaders: DEFAULT_SCENARIO_RESPONSE_HEADERS,
        delayMs: 0,
        failureType: null,
      });

      // Small delay to ensure timestamp advancement is observable
      await new Promise((resolve) => setTimeout(resolve, 20));

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(200);

      const [afterRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(afterRoute).toBeDefined();

      const afterScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, testRouteId));

      // Route identity and creation timestamp preserved
      expect(afterRoute.id).toBe(beforeRoute.id);
      expect(afterRoute.endpointId).toBe(beforeRoute.endpointId);
      expect(afterRoute.createdAt.getTime()).toBe(beforeRoute.createdAt.getTime());

      // updatedAt strictly advanced
      expect(afterRoute.updatedAt.getTime()).toBeGreaterThan(beforeRoute.updatedAt.getTime());

      // Scenarios strictly preserved
      expect(afterScenarios).toEqual(beforeScenarios);
    });

    it("25. advances updatedAt on a no-op update and rapid consecutive updates without delay", async () => {
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/noop-test" });
      expect(createRes.status).toBe(201);
      const testRouteId = createRes.body.route.id;

      const [beforeRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(beforeRoute).toBeDefined();

      // Submit identical values immediately: method GET, path /api/noop-test, isEnabled true
      const res1 = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/noop-test", isEnabled: true });

      expect(res1.status).toBe(200);
      expect(res1.body.route.method).toBe("GET");
      expect(res1.body.route.path).toBe("/api/noop-test");
      expect(res1.body.route.isEnabled).toBe(true);

      const [afterRoute1] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(afterRoute1).toBeDefined();

      expect(afterRoute1.updatedAt.getTime()).toBeGreaterThan(beforeRoute.updatedAt.getTime());
      expect(afterRoute1.createdAt.getTime()).toBe(beforeRoute.createdAt.getTime());

      // Immediate second update to verify strictly advancing updatedAt under rapid consecutive calls
      const res2 = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${testRouteId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: true });

      expect(res2.status).toBe(200);

      const [afterRoute2] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, testRouteId));
      expect(afterRoute2).toBeDefined();

      expect(afterRoute2.updatedAt.getTime()).toBeGreaterThan(afterRoute1.updatedAt.getTime());
    });

    // 8. Uniqueness and conflict handling
    it("26. rejects updating method and path to collide with an existing route under the same endpoint with HTTP 409", async () => {
      // Under endpointA1Id:
      // routeA1Id: GET /api/users
      // routeA2Id: POST /api/items

      // Attempt to update routeA1Id to POST /api/items (collides with routeA2Id)
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie)
        .send({
          method: "POST",
          path: "//api//items///", // Normalized to /api/items
        });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: "Conflict",
        message: "Route already exists for this method and path",
      });

      // Verify routeA1Id was not updated in database
      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(dbRoute.method).toBe("GET");
      expect(dbRoute.path).toBe("/api/users");
    });

    it("27. permits updating to the exact same method and path on the same route without false conflict", async () => {
      // Updating routeA2Id (POST /api/items) to POST /api/items + isEnabled: false
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA2Id}`)
        .set("Cookie", userACookie)
        .send({
          method: "POST",
          path: "/api/items",
          isEnabled: false,
        });

      expect(res.status).toBe(200);
      expect(res.body.route.method).toBe("POST");
      expect(res.body.route.path).toBe("/api/items");
      expect(res.body.route.isEnabled).toBe(false);
    });

    it("28. permits updating to an identical method and path that already exists under a different endpoint or different project", async () => {
      // routeA2SiblingId under endpointA2Id has GET /api/orders
      // routeBId under endpointBId has GET /api/users
      // We update routeA2Id under endpointA1Id to GET /api/orders
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA2Id}`)
        .set("Cookie", userACookie)
        .send({
          method: "GET",
          path: "/api/orders",
        });

      expect(res.status).toBe(200);
      expect(res.body.route.method).toBe("GET");
      expect(res.body.route.path).toBe("/api/orders");

      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA2Id));
      expect(dbRoute.method).toBe("GET");
      expect(dbRoute.path).toBe("/api/orders");
    });
  },
);

describeWithDatabase(
  "Route Deletion Endpoint (DELETE /api/projects/:projectId/endpoints/:endpointId/routes/:routeId)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    // Primary test user
    let userAId: string;
    let userACookie: string;
    let projectA1Id: string;
    let projectA2Id: string;
    let endpointA1Id: string;
    let endpointA2Id: string;
    let endpointA3Id: string;
    let routeA1Id: string;
    let routeA1SiblingId: string;
    let routeA2Id: string;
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
        secret: "test-auth-secret-for-routes-delete-tests",
        google: null,
      });

      app = createApp({ auth, db: connection.db });

      // Register User A
      const userAEmail = `route-del-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Project A1 under User A
      const projA1Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 1" });
      expect(projA1Res.status).toBe(201);
      projectA1Id = projA1Res.body.project.id;

      // Project A2 under User A
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.project.id;

      // Endpoint A1 under Project A1
      const epA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.endpoint.id;

      // Endpoint A2 under Project A1 (sibling endpoint)
      const epA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.endpoint.id;

      // Endpoint A3 under Project A2 (cross-project endpoint)
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.endpoint.id;

      // Route A1 under Endpoint A1
      const rA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/users" });
      expect(rA1Res.status).toBe(201);
      routeA1Id = rA1Res.body.route.id;

      // Sibling Route under Endpoint A1
      const rA1SibRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/api/users" });
      expect(rA1SibRes.status).toBe(201);
      routeA1SiblingId = rA1SibRes.body.route.id;

      // Route A2 under Endpoint A2 (sibling endpoint)
      const rA2Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA2Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/orders" });
      expect(rA2Res.status).toBe(201);
      routeA2Id = rA2Res.body.route.id;

      // Route A3 under Endpoint A3 (cross-project endpoint)
      const rA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointA3Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/items" });
      expect(rA3Res.status).toBe(201);
      routeA3Id = rA3Res.body.route.id;

      // Register User B
      const userBEmail = `route-del-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

      // Project B under User B
      const projBRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Project Beta" });
      expect(projBRes.status).toBe(201);
      projectBId = projBRes.body.project.id;

      // Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.endpoint.id;

      // Route B under Endpoint B
      const rBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes`)
        .set("Cookie", userBCookie)
        .send({ method: "GET", path: "/api/data" });
      expect(rBRes.status).toBe(201);
      routeBId = rBRes.body.route.id;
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

    // 1. Missing session -> 401
    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    // 2. Invalid session token -> 401
    it("2. rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    // 3. Invalid project UUID -> 400
    it("3. rejects invalid project UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    // 4. Invalid endpoint UUID -> 400
    it("4. rejects invalid endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    // 5. Invalid route UUID -> 400
    it("5. rejects invalid route UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/not-a-valid-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid route ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    // 6. Missing project -> generic 404
    it("6. returns generic HTTP 404 when project does not exist and preserves route in PostgreSQL", async () => {
      const nonexistentProjectId = crypto.randomUUID();
      const res = await request(app)
        .delete(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      const [r] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1Id));
      expect(r).toBeDefined();
    });

    // 7. Foreign-owned project -> generic 404
    it("7. returns generic HTTP 404 when project belongs to another user (foreign-owned project)", async () => {
      // User A attempts to delete User B's route under Project B
      const resA = await request(app)
        .delete(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}`)
        .set("Cookie", userACookie);

      expect(resA.status).toBe(404);
      expect(resA.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // User B attempts to delete User A's route under Project A1
      const resB = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA1Id}`)
        .set("Cookie", userBCookie);

      expect(resB.status).toBe(404);
      expect(resB.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Both routes preserved
      const [rA] = await connection.db.select().from(routes).where(eq(routes.id, routeA1Id));
      expect(rA).toBeDefined();
      const [rB] = await connection.db.select().from(routes).where(eq(routes.id, routeBId));
      expect(rB).toBeDefined();
    });

    // 8. Missing endpoint -> generic 404
    it("8. returns generic HTTP 404 when endpoint does not exist and preserves route in PostgreSQL", async () => {
      const nonexistentEndpointId = crypto.randomUUID();
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}/routes/${routeA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      const [r] = await connection.db.select().from(routes).where(eq(routes.id, routeA1Id));
      expect(r).toBeDefined();
    });

    // 9. Endpoint belonging to another project -> generic 404
    it("9. returns generic HTTP 404 when endpoint belongs to another project of the same user", async () => {
      // endpointA3Id belongs to projectA2Id; attempting delete under projectA1Id must fail
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA3Id}/routes/${routeA3Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      const [r] = await connection.db.select().from(routes).where(eq(routes.id, routeA3Id));
      expect(r).toBeDefined();
    });

    // 10. Missing route -> generic 404
    it("10. returns generic HTTP 404 when route does not exist", async () => {
      const nonexistentRouteId = crypto.randomUUID();
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${nonexistentRouteId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    // 11. Route belonging to a sibling endpoint -> generic 404
    it("11. returns generic HTTP 404 when route belongs to a sibling endpoint under the same project", async () => {
      // routeA2Id belongs to endpointA2Id; attempting delete under endpointA1Id must fail
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA2Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      const [r] = await connection.db.select().from(routes).where(eq(routes.id, routeA2Id));
      expect(r).toBeDefined();
    });

    // 12. Route belonging to another project or user -> generic 404
    it("12. returns generic HTTP 404 when route belongs to another project or another user", async () => {
      // routeA3Id belongs to projectA2Id; attempting delete under projectA1Id/endpointA1Id must fail
      const resCrossProj = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeA3Id}`)
        .set("Cookie", userACookie);

      expect(resCrossProj.status).toBe(404);
      expect(resCrossProj.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // routeBId belongs to User B; attempting delete under User A's project/endpoint must fail
      const resCrossUser = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${routeBId}`)
        .set("Cookie", userACookie);

      expect(resCrossUser.status).toBe(404);
      expect(resCrossUser.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      const [rA3] = await connection.db.select().from(routes).where(eq(routes.id, routeA3Id));
      expect(rA3).toBeDefined();
      const [rB] = await connection.db.select().from(routes).where(eq(routes.id, routeBId));
      expect(rB).toBeDefined();
    });

    // 13. Successful deletion -> 204 and empty body
    it("13. allows owner to delete route, returning HTTP 204 with empty body, and removes route from PostgreSQL", async () => {
      // Create dedicated route for deletion
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "DELETE", path: "/api/route-for-deletion" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(204);
      expect(res.body).toEqual({});
      expect(res.text).toBe("");

      // Verify row removed from PostgreSQL
      const rows = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, targetRouteId));
      expect(rows).toHaveLength(0);
    });

    // 14. Repeated deletion -> 404
    it("14. returns HTTP 404 on repeated deletion of the same route", async () => {
      // Create dedicated route
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/route-repeated-del" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      // First delete -> 204
      const firstDelRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(firstDelRes.status).toBe(204);

      // Repeated delete -> 404
      const secondDelRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(secondDelRes.status).toBe(404);
      expect(secondDelRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    // 15. Deleted route is no longer retrievable or updatable
    it("15. verifies deleted route is no longer retrievable via GET or updatable via PATCH", async () => {
      // Create dedicated route
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "POST", path: "/api/route-no-longer-retrievable" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      // Delete route
      const delRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(delRes.status).toBe(204);

      // Retrieval via GET /:routeId -> 404
      const getRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(getRes.status).toBe(404);
      expect(getRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Updating via PATCH /:routeId -> 404
      const patchRes = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });
      expect(patchRes.status).toBe(404);
      expect(patchRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Excluded from route collection listing GET /
      const listRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie);
      expect(listRes.status).toBe(200);
      const foundInList = listRes.body.routes.some((r: any) => r.id === targetRouteId);
      expect(foundInList).toBe(false);
    });

    // 16. Scenarios and scenario conditions are cascade-deleted
    it("16. cascades deletion across scenarios and scenario conditions in PostgreSQL", async () => {
      // Create dedicated route
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/route-cascade-test" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      // Default scenario was automatically created
      const defaultScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, targetRouteId));
      expect(defaultScenarios).toHaveLength(1);
      const defaultScenarioId = defaultScenarios[0].id;

      // Insert an additional conditional scenario
      const [customScenario] = await connection.db
        .insert(scenarios)
        .values({
          routeId: targetRouteId,
          name: "custom-outcome",
          isDefault: false,
          priority: 10,
          statusCode: 201,
        })
        .returning();
      expect(customScenario).toBeDefined();

      // Insert scenario conditions for both scenarios
      const [cond1] = await connection.db
        .insert(scenarioConditions)
        .values({
          scenarioId: defaultScenarioId,
          source: "query",
          property: "mode",
          operator: "equals",
          value: "test",
        })
        .returning();
      expect(cond1).toBeDefined();

      const [cond2] = await connection.db
        .insert(scenarioConditions)
        .values({
          scenarioId: customScenario.id,
          source: "header",
          property: "x-version",
          operator: "equals",
          value: "v2",
        })
        .returning();
      expect(cond2).toBeDefined();

      // Delete the route
      const delRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(delRes.status).toBe(204);

      // Verify route is deleted
      const dbRoutes = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, targetRouteId));
      expect(dbRoutes).toHaveLength(0);

      // Verify both scenarios were cascaded
      const dbScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, targetRouteId));
      expect(dbScenarios).toHaveLength(0);

      // Verify both conditions were cascaded
      const dbCond1 = await connection.db
        .select()
        .from(scenarioConditions)
        .where(eq(scenarioConditions.id, cond1.id));
      expect(dbCond1).toHaveLength(0);

      const dbCond2 = await connection.db
        .select()
        .from(scenarioConditions)
        .where(eq(scenarioConditions.id, cond2.id));
      expect(dbCond2).toHaveLength(0);
    });

    // 17. Request-history records survive with route_id and scenario_id set to NULL
    it("17. preserves request_history records while setting route_id and scenario_id to NULL", async () => {
      // Create dedicated route
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/route-history-test" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      // Get default scenario
      const [defaultScenario] = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, targetRouteId));
      expect(defaultScenario).toBeDefined();

      // Insert request history record pointing to this route and scenario
      const [histRecord] = await connection.db
        .insert(requestHistory)
        .values({
          projectId: projectA1Id,
          endpointId: endpointA1Id,
          routeId: targetRouteId,
          scenarioId: defaultScenario.id,
          scenarioName: "success",
          httpMethod: "GET",
          path: "/api/route-history-test",
          statusCode: 200,
          durationMs: 42,
          delayMs: 0,
          matched: true,
        })
        .returning();
      expect(histRecord).toBeDefined();

      // 1. Read and retain the complete inserted request_history record before deletion
      const [beforeHist] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, histRecord.id));
      expect(beforeHist).toBeDefined();
      expect(beforeHist.routeId).toBe(targetRouteId);
      expect(beforeHist.scenarioId).toBe(defaultScenario.id);

      // 2. Delete the route
      const delRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);
      expect(delRes.status).toBe(204);

      // Verify route and scenario are gone
      const dbRoutes = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, targetRouteId));
      expect(dbRoutes).toHaveLength(0);

      const dbScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, targetRouteId));
      expect(dbScenarios).toHaveLength(0);

      // 3. Read the history record again
      const [afterHist] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, histRecord.id));
      expect(afterHist).toBeDefined();

      // 4. Assert that the complete record is unchanged except routeId and scenarioId become null
      expect(afterHist).toEqual({
        ...beforeHist,
        routeId: null,
        scenarioId: null,
      });
      expect(afterHist.id).toBe(beforeHist.id);
      expect(afterHist.projectId).toBe(projectA1Id);
      expect(afterHist.endpointId).toBe(endpointA1Id);
      expect(afterHist.routeId).toBeNull();
      expect(afterHist.scenarioId).toBeNull();
      expect(afterHist.scenarioName).toBe("success");
      expect(afterHist.httpMethod).toBe("GET");
      expect(afterHist.path).toBe("/api/route-history-test");
      expect(afterHist.statusCode).toBe(200);
      expect(afterHist.durationMs).toBe(42);
      expect(afterHist.delayMs).toBe(0);
      expect(afterHist.matched).toBe(true);
      expect(afterHist.failureType).toBeNull();
      expect(afterHist.createdAt).toEqual(beforeHist.createdAt);
    });

    // 18. Sibling routes and endpoints remain unchanged
    it("18. preserves sibling routes under the same endpoint and sibling endpoints under the same project", async () => {
      // 1. Create a dedicated target route under endpointA1Id
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes`)
        .set("Cookie", userACookie)
        .send({ method: "GET", path: "/api/sibling-preservation-target" });
      expect(createRes.status).toBe(201);
      const targetRouteId = createRes.body.route.id;

      // 2. Capture the relevant sibling route and sibling endpoint records before deletion
      const [beforeSiblingRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1SiblingId));
      expect(beforeSiblingRoute).toBeDefined();

      const [beforeSiblingEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA2Id));
      expect(beforeSiblingEndpoint).toBeDefined();

      const [beforeRouteOnSiblingEndpoint] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA2Id));
      expect(beforeRouteOnSiblingEndpoint).toBeDefined();

      // 3. Send DELETE for the target route using the authenticated User A session
      const delRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}/routes/${targetRouteId}`)
        .set("Cookie", userACookie);

      // 4. Assert HTTP 204 with an empty response
      expect(delRes.status).toBe(204);
      expect(delRes.body).toEqual({});
      expect(delRes.text).toBe("");

      // 5. Query PostgreSQL and verify the target route no longer exists
      const targetCheck = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, targetRouteId));
      expect(targetCheck).toHaveLength(0);

      // 6. Verify the sibling route under the same endpoint still exists and its relevant fields are unchanged
      const [afterSiblingRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA1SiblingId));
      expect(afterSiblingRoute).toBeDefined();
      expect(afterSiblingRoute).toEqual(beforeSiblingRoute);

      // 7. Verify the sibling endpoint under the same project still exists and its relevant fields are unchanged
      const [afterSiblingEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA2Id));
      expect(afterSiblingEndpoint).toBeDefined();
      expect(afterSiblingEndpoint).toEqual(beforeSiblingEndpoint);

      // 8. Verify the route belonging to that sibling endpoint also remains unchanged
      const [afterRouteOnSiblingEndpoint] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeA2Id));
      expect(afterRouteOnSiblingEndpoint).toBeDefined();
      expect(afterRouteOnSiblingEndpoint).toEqual(beforeRouteOnSiblingEndpoint);
    });
  },
);
