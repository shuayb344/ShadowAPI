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
import {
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
      projectBId = projBRes.body.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.id;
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
          message: "Project not found",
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
          message: "Project not found",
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
          message: "Project not found",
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
          message: "Project not found",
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
          message: "Project not found",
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
          responseBody: null,
          responseHeaders: null,
          delayMs: 0,
          failureType: null,
        });
        expect(typeof defaultScenario.id).toBe("string");
        expect(defaultScenario.createdAt).toBeInstanceOf(Date);
        expect(defaultScenario.updatedAt).toBeInstanceOf(Date);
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
        const endpoint2Id = ep2Res.body.id;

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
        const concurrentEpId = freshEpRes.body.id;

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
          // Inside its transaction, SELECT ... FOR KEY SHARE will block waiting for deleteClient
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
            expectedQueryPattern: /for key share/i,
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
            message: "Project not found",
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
        const concurrentProjId = freshProjRes.body.id;

        const freshEpRes = await request(app)
          .post(`/api/projects/${concurrentProjId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Endpoint In Project Being Deleted" });
        expect(freshEpRes.status).toBe(201);
        const concurrentEpId = freshEpRes.body.id;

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
            expectedQueryPattern: /for key share/i,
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
            message: "Project not found",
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
      projectAId = projARes.body.id;

      // Create Project A2 under User A (for cross-project mismatch tests)
      const projA2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Project Alpha 2" });
      expect(projA2Res.status).toBe(201);
      projectA2Id = projA2Res.body.id;

      // Create Endpoint A1 under Project A (will have routes)
      const epA1Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.id;

      // Create Endpoint A2 under Project A (sibling endpoint for cross-endpoint isolation)
      const epA2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 2 (Sibling)" });
      expect(epA2Res.status).toBe(201);
      endpointA2Id = epA2Res.body.id;

      // Create Endpoint A3 under Project A2 (for cross-project mismatch tests)
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3 (Other Project)" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.id;

      // Create Endpoint Empty under Project A (will remain with 0 routes)
      const epEmptyRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Empty" });
      expect(epEmptyRes.status).toBe(201);
      endpointEmptyId = epEmptyRes.body.id;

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
      projectBId = projBRes.body.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.id;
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
          message: "Project not found",
        });
      });

      it("returns identical generic HTTP 404 for foreign-owned project", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectBId}/endpoints/${endpointA1Id}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({
          error: "Not Found",
          message: "Project not found",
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
          message: "Project not found",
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
          message: "Project not found",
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
          message: "Project not found",
        });
      });
    });

    describe("Collection Retrieval and Empty Collection", () => {
      it("returns HTTP 200 with { routes: [] } for an existing endpoint with no routes", async () => {
        const res = await request(app)
          .get(`/api/projects/${projectAId}/endpoints/${endpointEmptyId}/routes`)
          .set("Cookie", userACookie);

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ routes: [] });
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
        const orderEpId = orderEpRes.body.id;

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
        const tieEpId = tieEpRes.body.id;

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
      projectA1Id = projA1Res.body.id;

      // Create Endpoint A1 under Project A1
      const epA1Res = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 1" });
      expect(epA1Res.status).toBe(201);
      endpointA1Id = epA1Res.body.id;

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
      endpointA2Id = epA2Res.body.id;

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
      projectA2Id = projA2Res.body.id;

      // Create Endpoint A3 under Project A2
      const epA3Res = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Alpha 3" });
      expect(epA3Res.status).toBe(201);
      endpointA3Id = epA3Res.body.id;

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
      projectBId = projBRes.body.id;

      // Create Endpoint B under Project B
      const epBRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "Endpoint Beta" });
      expect(epBRes.status).toBe(201);
      endpointBId = epBRes.body.id;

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
        message: "Project not found",
      });
    });

    it("8. returns identical generic HTTP 404 for foreign-owned project", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectBId}/endpoints/${endpointBId}/routes/${routeBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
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
        message: "Project not found",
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
        message: "Project not found",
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
        message: "Project not found",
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
        message: "Project not found",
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
        message: "Project not found",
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
        message: "Project not found",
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
        responseBody: null,
        responseHeaders: null,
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
