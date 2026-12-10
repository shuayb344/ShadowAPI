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
  apiKeys,
  endpointCors,
  endpoints,
  projects,
  requestHistory,
  routes,
  scenarioConditions,
  scenarios,
  usageRecords,
  user,
} from "../db/schema.js";
import {
  ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT,
  isEndpointPublicIdCollision,
  PG_UNIQUE_VIOLATION_CODE,
} from "./endpoints.router.js";

interface ClientWithProcessId {
  processID: number;
}

function getClientProcessId(client: unknown): number {
  return (client as ClientWithProcessId).processID;
}

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase("Endpoint Creation Endpoint (POST /api/projects/:projectId/endpoints)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // Primary test user
  let userAId: string;
  let userACookie: string;
  let projectAId: string;

  // Secondary test user for ownership isolation tests
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-endpoints-integration-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `endpoint-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

    // Register User B
    const userBEmail = `endpoint-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
    it("rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .send({ name: "Checkout API" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token-12345")
        .send({ name: "Checkout API" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Project ownership and parameters", () => {
    it("rejects malformed project UUID with HTTP 400", async () => {
      const res = await request(app)
        .post("/api/projects/not-a-valid-uuid/endpoints")
        .set("Cookie", userACookie)
        .send({ name: "Checkout API" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(Array.isArray(res.body.details)).toBe(true);
    });

    it("returns HTTP 404 when project does not exist", async () => {
      const nonexistentProjectId = "a0000000-0000-4000-a000-000000000999";
      const res = await request(app)
        .post(`/api/projects/${nonexistentProjectId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Checkout API" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("enforces ownership isolation: returns identical HTTP 404 when targeting another user's project", async () => {
      // User A attempts to create an endpoint in User B's project
      const res = await request(app)
        .post(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Hijacked Endpoint" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Verify no endpoint was inserted for Project B
      const rows = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.projectId, projectBId));
      expect(rows.length).toBe(0);
    });
  });

  describe("Validation", () => {
    it("rejects missing name with HTTP 400", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name is required");
    });

    it("rejects empty name with HTTP 400", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects whitespace-only name with HTTP 400", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "    " });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects non-string name types with HTTP 400", async () => {
      const numberRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: 12345 });
      expect(numberRes.status).toBe(400);
      expect(numberRes.body.error).toBe("Bad Request");

      const nullRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: null });
      expect(nullRes.status).toBe(400);
      expect(nullRes.body.error).toBe("Bad Request");

      const boolRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: true });
      expect(boolRes.status).toBe(400);
      expect(boolRes.body.error).toBe("Bad Request");
    });

    it("rejects name shorter than 3 characters with HTTP 400", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "ab" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects name longer than 50 characters with HTTP 400", async () => {
      const longName = "a".repeat(51);
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: longName });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at most 50 characters");
    });

    it("accepts valid name of exactly 50 characters", async () => {
      const exact50Name = "a".repeat(50);
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: exact50Name });

      expect(res.status).toBe(201);
      expect(res.body.endpoint.name).toBe(exact50Name);
    });

    it("trims surrounding whitespace on valid names", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "   Trimmed Endpoint Name   " });

      expect(res.status).toBe(201);
      expect(res.body.endpoint.name).toBe("Trimmed Endpoint Name");
    });

    it("rejects additional properties with HTTP 400", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({
          name: "Valid Name",
          id: "a0000000-0000-4000-a000-000000000123",
          projectId: projectAId,
          publicId: "ep_custom",
          isEnabled: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ownerId: userAId,
          extraField: "not allowed",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toMatch(/Unrecognized key/);
    });
  });

  describe("Successful creation", () => {
    it("returns HTTP 201 with complete endpoint entity matching all specifications", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "  Checkout Service API  " });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty("endpoint");
      const { endpoint } = res.body;

      // Verify trimmed name and parent project ID
      expect(endpoint.name).toBe("Checkout Service API");
      expect(endpoint.projectId).toBe(projectAId);

      // Verify UUID id format
      expect(typeof endpoint.id).toBe("string");
      expect(endpoint.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );

      // Verify publicId: 'ep_' followed by 22 base64url characters (16 bytes)
      expect(typeof endpoint.publicId).toBe("string");
      expect(endpoint.publicId).toMatch(/^ep_[A-Za-z0-9_-]{22}$/);

      // Verify isEnabled is true
      expect(endpoint.isEnabled).toBe(true);

      // Verify timestamps
      expect(typeof endpoint.createdAt).toBe("string");
      expect(typeof endpoint.updatedAt).toBe("string");
      expect(new Date(endpoint.createdAt).getTime()).not.toBeNaN();
      expect(new Date(endpoint.updatedAt).getTime()).not.toBeNaN();

      // Assert PostgreSQL database record matches
      const [dbRecord] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpoint.id));

      expect(dbRecord).toBeDefined();
      expect(dbRecord.projectId).toBe(projectAId);
      expect(dbRecord.name).toBe("Checkout Service API");
      expect(dbRecord.publicId).toBe(endpoint.publicId);
      expect(dbRecord.isEnabled).toBe(true);

      // Verify no routes were automatically created
      const attachedRoutes = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.endpointId, endpoint.id));
      expect(attachedRoutes.length).toBe(0);

      // Verify no scenarios were automatically created
      const attachedScenarios = await connection.db
        .select({ id: scenarios.id })
        .from(scenarios)
        .innerJoin(routes, eq(scenarios.routeId, routes.id))
        .where(eq(routes.endpointId, endpoint.id));
      expect(attachedScenarios.length).toBe(0);
    });

    it("generates distinct public IDs across multiple endpoint creations", async () => {
      const res1 = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint One" });
      expect(res1.status).toBe(201);

      const res2 = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint Two" });
      expect(res2.status).toBe(201);

      expect(res1.body.endpoint.publicId).not.toBe(res2.body.endpoint.publicId);
      expect(res1.body.endpoint.id).not.toBe(res2.body.endpoint.id);
    });
  });

  describe("Public ID collision handling", () => {
    it("correctly identifies PostgreSQL 23505 endpoints_public_id_unique errors with helper", () => {
      const genuineCollisionError = {
        name: "DrizzleQueryError",
        message: "Failed query",
        cause: {
          code: PG_UNIQUE_VIOLATION_CODE,
          constraint: ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT,
        },
      };
      expect(isEndpointPublicIdCollision(genuineCollisionError)).toBe(true);

      // Top-level error shape (direct pg DatabaseError)
      const directPgError = {
        code: PG_UNIQUE_VIOLATION_CODE,
        constraint: ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT,
      };
      expect(isEndpointPublicIdCollision(directPgError)).toBe(true);

      // Different unique constraint
      const otherConstraintError = {
        cause: {
          code: PG_UNIQUE_VIOLATION_CODE,
          constraint: "routes_endpoint_id_method_path_unique",
        },
      };
      expect(isEndpointPublicIdCollision(otherConstraintError)).toBe(false);

      // Different error code (e.g. foreign key 23503)
      const fkError = {
        cause: {
          code: "23503",
          constraint: ENDPOINTS_PUBLIC_ID_UNIQUE_CONSTRAINT,
        },
      };
      expect(isEndpointPublicIdCollision(fkError)).toBe(false);

      // Non-object or null error
      expect(isEndpointPublicIdCollision(null)).toBe(false);
      expect(isEndpointPublicIdCollision("error string")).toBe(false);
    });

    it("retries on collision and succeeds on the second attempt when injected generator collides once", async () => {
      // Create an endpoint with a known pre-existing public ID
      const initialRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Existing Colliding Endpoint" });
      expect(initialRes.status).toBe(201);
      const existingPublicId = initialRes.body.endpoint.publicId;

      // Injected generator: attempt 1 returns existingPublicId (causing 23505 collision),
      // attempt 2 returns freshUniquePublicId
      const freshUniquePublicId = `ep_second_attempt_${Date.now()}`;
      let callCount = 0;
      const collidingGenerator = () => {
        callCount++;
        if (callCount === 1) {
          return existingPublicId;
        }
        return freshUniquePublicId;
      };

      const customApp = createApp({
        auth,
        db: connection.db,
        generateEndpointPublicId: collidingGenerator,
      });

      const res = await request(customApp)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Retry Succeeded Endpoint" });

      expect(res.status).toBe(201);
      expect(res.body.endpoint.publicId).toBe(freshUniquePublicId);
      expect(callCount).toBe(2);

      // Verify the record was inserted into database with freshUniquePublicId
      const [inserted] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.publicId, freshUniquePublicId));
      expect(inserted).toBeDefined();
      expect(inserted.name).toBe("Retry Succeeded Endpoint");
    });

    it("forwards error to 500 handler when all three attempts collide", async () => {
      // Create an endpoint with a known public ID
      const initialRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Permanent Collision Endpoint" });
      expect(initialRes.status).toBe(201);
      const collidedPublicId = initialRes.body.endpoint.publicId;

      let callCount = 0;
      const alwaysCollidingGenerator = () => {
        callCount++;
        return collidedPublicId;
      };

      const customApp = createApp({
        auth,
        db: connection.db,
        generateEndpointPublicId: alwaysCollidingGenerator,
      });

      const res = await request(customApp)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Never Created Endpoint" });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
      // All 3 bounded attempts were exhausted
      expect(callCount).toBe(3);
    });

    it("does not retry unrelated errors and immediately forwards them", async () => {
      let callCount = 0;
      const throwingGenerator = () => {
        callCount++;
        throw new Error("Simulated generator failure");
      };

      const customApp = createApp({
        auth,
        db: connection.db,
        generateEndpointPublicId: throwingGenerator,
      });

      const res = await request(customApp)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Fail Immediately" });

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        error: "Internal Server Error",
        message: "An unexpected error occurred",
      });
      // Should not retry non-collision errors
      expect(callCount).toBe(1);
    });
  });

  describe("Concurrency and PostgreSQL Row Locking", () => {
    interface LockWaitInfo {
      pid: number;
      waitEventType: string | null;
      waitEvent: string | null;
      blockingPids: number[];
      query: string | null;
    }

    /**
     * Polls PostgreSQL `pg_stat_activity` until a backend session is observed
     * actively blocked on a lock held by `blockingPid`, or until `timeoutMs` expires.
     *
     * Optionally filters by `expectedQueryPattern` to ensure the blocked session is
     * executing the specific expected statement.
     */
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

      const patternDesc = expectedQueryPattern
        ? ` matching query pattern ${expectedQueryPattern}`
        : "";
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for PostgreSQL session to block on PID ${blockingPid}${patternDesc}. ` +
          `No session was observed with wait_event_type = 'Lock' and blocking_pids containing ${blockingPid}.`,
      );
    }

    it("creation with FOR KEY SHARE blocks concurrent project deletion until creation commits, cascading deletion cleanly", async () => {
      // User creates a project for this test
      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Concurrent Project A" });
      expect(projRes.status).toBe(201);
      const testProjId = projRes.body.project.id;

      // Coordinate locks with dedicated database client connections and an independent observer
      const client1 = await connection.pool.connect();
      const client2 = await connection.pool.connect();
      const observer = await connection.pool.connect();
      let deletePromise: Promise<unknown> | null = null;

      try {
        // Client 1 begins transaction and acquires FOR KEY SHARE on the project row
        await client1.query("BEGIN");
        const lockRes = await client1.query(
          `SELECT id FROM "projects" WHERE id = $1 AND owner_id = $2 FOR KEY SHARE`,
          [testProjId, userAId],
        );
        expect(lockRes.rows.length).toBe(1);

        // Client 2 initiates DELETE - this will block waiting on client 1's KEY SHARE lock
        let deleteCompleted = false;
        deletePromise = client2
          .query(`DELETE FROM "projects" WHERE id = $1 AND owner_id = $2`, [
            testProjId,
            userAId,
          ])
          .then((r) => {
            deleteCompleted = true;
            return r;
          });

        // Synchronize based on observable PostgreSQL lock-wait state:
        // Wait until PostgreSQL records that client 2 is actively blocked on client 1's PID with wait_event_type = 'Lock'
        const lockWait = await waitForLockBlocker({
          observer,
          blockingPid: getClientProcessId(client1),
        });

        expect(lockWait.waitEventType).toBe("Lock");
        expect(lockWait.blockingPids).toContain(getClientProcessId(client1));
        expect(lockWait.pid).toBe(getClientProcessId(client2));
        expect(deleteCompleted).toBe(false);

        // Client 1 inserts endpoint and commits
        const publicId = `ep_conc_cascade_${Date.now()}`;
        await client1.query(
          `INSERT INTO "endpoints" (project_id, public_id, name) VALUES ($1, $2, $3)`,
          [testProjId, publicId, "Cascade Test Endpoint"],
        );
        await client1.query("COMMIT");

        // Now Client 2's delete unblocks and completes
        await deletePromise;
        expect(deleteCompleted).toBe(true);

        // Verify the project is gone
        const projCheck = await client1.query(
          `SELECT id FROM "projects" WHERE id = $1`,
          [testProjId],
        );
        expect(projCheck.rows.length).toBe(0);

        // Verify the endpoint was cleanly cascaded by PostgreSQL and is NOT orphaned
        const endpointCheck = await client1.query(
          `SELECT id FROM "endpoints" WHERE public_id = $1`,
          [publicId],
        );
        expect(endpointCheck.rows.length).toBe(0);
      } finally {
        // Release the blocking transaction first so competing operation can unblock
        await client1.query("ROLLBACK").catch(() => {});
        // Await the competing operation settling before releasing database clients
        if (deletePromise) {
          await deletePromise.catch(() => {});
        }
        client1.release();
        client2.release();
        observer.release();
      }
    });

    it("uncommitted project deletion blocks creation; when deletion commits, creation unblocks and returns 404 without inserting", async () => {
      // User creates a project for this test
      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Concurrent Project B" });
      expect(projRes.status).toBe(201);
      const testProjId = projRes.body.project.id;

      const deleteClient = await connection.pool.connect();
      const observer = await connection.pool.connect();
      let creationPromise: Promise<unknown> | null = null;

      try {
        // Delete client begins transaction and deletes the project row (holding exclusive row lock)
        await deleteClient.query("BEGIN");
        await deleteClient.query(
          `DELETE FROM "projects" WHERE id = $1 AND owner_id = $2`,
          [testProjId, userAId],
        );

        // Endpoint creation request is dispatched via HTTP Supertest
        // Inside its transaction, SELECT ... FOR UPDATE will block waiting for deleteClient
        let creationFinished = false;
        let creationResponse: request.Response | null = null;
        creationPromise = request(app)
          .post(`/api/projects/${testProjId}/endpoints`)
          .set("Cookie", userACookie)
          .send({ name: "Racing Endpoint" })
          .then((res) => {
            creationFinished = true;
            creationResponse = res;
            return res;
          });

        // Synchronize based on observable PostgreSQL lock-wait state:
        // Specifically verify that the blocked session is executing the endpoint creation route's
        // SELECT ... FOR UPDATE query on projects (the cap check needs an exclusive parent lock)
        const lockWait = await waitForLockBlocker({
          observer,
          blockingPid: getClientProcessId(deleteClient),
          expectedQueryPattern: /select\s+"id"\s+from\s+"projects".*for update/i,
        });

        expect(lockWait.waitEventType).toBe("Lock");
        expect(lockWait.blockingPids).toContain(getClientProcessId(deleteClient));
        expect(lockWait.query).toMatch(
          /select\s+"id"\s+from\s+"projects".*for update/i,
        );
        expect(creationFinished).toBe(false);

        // Delete client commits the deletion
        await deleteClient.query("COMMIT");

        // Creation request unblocks and finishes
        await creationPromise;
        expect(creationFinished).toBe(true);

        // The endpoint creation must return HTTP 404 "Project not found"
        expect(creationResponse).not.toBeNull();
        expect(creationResponse!.status).toBe(404);
        expect(creationResponse!.body).toEqual({
          error: "Not Found",
          message: "Project not found",
        });

        // Verify no orphaned endpoint exists in PostgreSQL
        const remainingEndpoints = await connection.db
          .select()
          .from(endpoints)
          .where(eq(endpoints.projectId, testProjId));
        expect(remainingEndpoints.length).toBe(0);
      } finally {
        // Release the blocking transaction first so the competing HTTP request can unblock
        await deleteClient.query("ROLLBACK").catch(() => {});
        // Await the competing HTTP request settling before releasing database clients
        if (creationPromise) {
          await creationPromise.catch(() => {});
        }
        deleteClient.release();
        observer.release();
      }
    });
  });
});

describeWithDatabase("Endpoint Listing Endpoint (GET /api/projects/:projectId/endpoints)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // Primary test user
  let userAId: string;
  let userACookie: string;
  let projectAId: string;

  // Secondary test user for ownership isolation tests
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-endpoints-listing-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `endpoint-list-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

    // Create Project A
    const projARes = await request(app)
      .post("/api/projects")
      .set("Cookie", userACookie)
      .send({ name: "Listing Alpha" });
    expect(projARes.status).toBe(201);
    projectAId = projARes.body.project.id;

    // Register User B
    const userBEmail = `endpoint-list-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

    // Create Project B
    const projBRes = await request(app)
      .post("/api/projects")
      .set("Cookie", userBCookie)
      .send({ name: "Listing Beta" });
    expect(projBRes.status).toBe(201);
    projectBId = projBRes.body.project.id;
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
      const res = await request(app).get(`/api/projects/${projectAId}/endpoints`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", "better-auth.session_token=invalid-token-value");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Validation", () => {
    it("rejects malformed project UUID with HTTP 400", async () => {
      const res = await request(app)
        .get("/api/projects/not-a-valid-uuid/endpoints")
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });
  });

  describe("Ownership and not-found behavior", () => {
    it("returns HTTP 404 when project does not exist", async () => {
      const nonexistentId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${nonexistentId}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("returns identical HTTP 404 when project belongs to another user", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectBId}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });
  });

  describe("Endpoint collection retrieval", () => {
    it("returns HTTP 200 with empty array when project has no endpoints", async () => {
      const emptyProjRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Empty Project" });
      expect(emptyProjRes.status).toBe(201);
      const emptyProjId = emptyProjRes.body.project.id;

      const res = await request(app)
        .get(`/api/projects/${emptyProjId}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        endpoints: [],
        pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
      });
    });

    it("lists multiple endpoints belonging to the requested project with exact seven fields", async () => {
      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Multi Endpoint Project" });
      expect(projRes.status).toBe(201);
      const projId = projRes.body.project.id;

      const ep1Res = await request(app)
        .post(`/api/projects/${projId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Users API" });
      expect(ep1Res.status).toBe(201);

      const ep2Res = await request(app)
        .post(`/api/projects/${projId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Orders API" });
      expect(ep2Res.status).toBe(201);

      const ep3Res = await request(app)
        .post(`/api/projects/${projId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Payments API" });
      expect(ep3Res.status).toBe(201);

      const res = await request(app)
        .get(`/api/projects/${projId}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.endpoints)).toBe(true);
      expect(res.body.endpoints).toHaveLength(3);

      const names = res.body.endpoints.map((e: { name: string }) => e.name);
      expect(names).toContain("Users API");
      expect(names).toContain("Orders API");
      expect(names).toContain("Payments API");

      // Verify each endpoint contains exactly the specified seven fields
      for (const ep of res.body.endpoints) {
        expect(Object.keys(ep).sort()).toEqual([
          "createdAt",
          "id",
          "isEnabled",
          "name",
          "projectId",
          "publicId",
          "updatedAt",
        ]);
        expect(ep.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        );
        expect(ep.projectId).toBe(projId);
        expect(typeof ep.name).toBe("string");
        expect(ep.publicId).toMatch(/^ep_[A-Za-z0-9_-]{22}$/);
        expect(ep.isEnabled).toBe(true);
        expect(new Date(ep.createdAt).toISOString()).toBe(ep.createdAt);
        expect(new Date(ep.updatedAt).toISOString()).toBe(ep.updatedAt);
      }
    });

    it("excludes endpoints belonging to other projects of the same user and other users", async () => {
      // Project 1 (User A)
      const p1Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Exclusion P1" });
      const p1Id = p1Res.body.project.id;

      // Project 2 (User A)
      const p2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Exclusion P2" });
      const p2Id = p2Res.body.project.id;

      // Project 3 (User B)
      const p3Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Exclusion P3" });
      const p3Id = p3Res.body.project.id;

      // Create endpoints in each project
      const ep1 = await request(app)
        .post(`/api/projects/${p1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "P1 Endpoint" });
      expect(ep1.status).toBe(201);

      const ep2 = await request(app)
        .post(`/api/projects/${p2Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "P2 Endpoint" });
      expect(ep2.status).toBe(201);

      const ep3 = await request(app)
        .post(`/api/projects/${p3Id}/endpoints`)
        .set("Cookie", userBCookie)
        .send({ name: "P3 Endpoint" });
      expect(ep3.status).toBe(201);

      // List P1 endpoints
      const res = await request(app)
        .get(`/api/projects/${p1Id}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.endpoints).toHaveLength(1);
      expect(res.body.endpoints[0].id).toBe(ep1.body.endpoint.id);
      expect(res.body.endpoints[0].projectId).toBe(p1Id);
      expect(res.body.endpoints[0].name).toBe("P1 Endpoint");

      // Verify P2 and P3 endpoint IDs do not appear
      const returnedIds = res.body.endpoints.map((e: { id: string }) => e.id);
      expect(returnedIds).not.toContain(ep2.body.endpoint.id);
      expect(returnedIds).not.toContain(ep3.body.endpoint.id);
    });

    it("orders results deterministically by createdAt DESC, then id DESC", async () => {
      const orderProjRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Ordering Project" });
      const orderProjId = orderProjRes.body.project.id;

      const tOld = new Date("2026-01-01T10:00:00.000Z");
      const tTie = new Date("2026-01-02T10:00:00.000Z");
      const tNew = new Date("2026-01-03T10:00:00.000Z");

      // Insert 4 endpoints directly to control timestamps and tie-breaking precisely
      const [epOld] = await connection.db
        .insert(endpoints)
        .values({
          projectId: orderProjId,
          name: "Old Endpoint",
          publicId: `ep_order_old_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: tOld,
          updatedAt: tOld,
        })
        .returning();

      const [epTieA] = await connection.db
        .insert(endpoints)
        .values({
          projectId: orderProjId,
          name: "Tie Endpoint A",
          publicId: `ep_order_tie_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: tTie,
          updatedAt: tTie,
        })
        .returning();

      const [epTieB] = await connection.db
        .insert(endpoints)
        .values({
          projectId: orderProjId,
          name: "Tie Endpoint B",
          publicId: `ep_order_tie_b_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: tTie,
          updatedAt: tTie,
        })
        .returning();

      const [epNew] = await connection.db
        .insert(endpoints)
        .values({
          projectId: orderProjId,
          name: "New Endpoint",
          publicId: `ep_order_new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          createdAt: tNew,
          updatedAt: tNew,
        })
        .returning();

      const res = await request(app)
        .get(`/api/projects/${orderProjId}/endpoints`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.endpoints).toHaveLength(4);

      // Expected order:
      // 1. epNew (createdAt = Jan 3)
      // 2. Higher UUID between epTieA and epTieB (createdAt = Jan 2)
      // 3. Lower UUID between epTieA and epTieB (createdAt = Jan 2)
      // 4. epOld (createdAt = Jan 1)
      const expectedTieFirst = epTieA.id > epTieB.id ? epTieA : epTieB;
      const expectedTieSecond = epTieA.id > epTieB.id ? epTieB : epTieA;

      expect(res.body.endpoints[0].id).toBe(epNew.id);
      expect(res.body.endpoints[1].id).toBe(expectedTieFirst.id);
      expect(res.body.endpoints[2].id).toBe(expectedTieSecond.id);
      expect(res.body.endpoints[3].id).toBe(epOld.id);
    });
  });
});

describeWithDatabase("Endpoint Retrieval Endpoint (GET /api/projects/:projectId/endpoints/:endpointId)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // User A
  let userAId: string;
  let userACookie: string;
  let projectA1Id: string;
  let endpointA1Id: string;
  let endpointA1PublicId: string;
  let projectA2Id: string;
  let endpointA2Id: string;

  // User B
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;
  let endpointBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-endpoints-retrieval-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `endpoint-get-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      .send({ name: "Project A1" });
    expect(projA1Res.status).toBe(201);
    projectA1Id = projA1Res.body.project.id;

    // Create Endpoint A1 under Project A1
    const epA1Res = await request(app)
      .post(`/api/projects/${projectA1Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "Endpoint Alpha" });
    expect(epA1Res.status).toBe(201);
    endpointA1Id = epA1Res.body.endpoint.id;
    endpointA1PublicId = epA1Res.body.endpoint.publicId;

    // Create Project A2 for User A
    const projA2Res = await request(app)
      .post("/api/projects")
      .set("Cookie", userACookie)
      .send({ name: "Project A2" });
    expect(projA2Res.status).toBe(201);
    projectA2Id = projA2Res.body.project.id;

    // Create Endpoint A2 under Project A2
    const epA2Res = await request(app)
      .post(`/api/projects/${projectA2Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "Endpoint Secondary" });
    expect(epA2Res.status).toBe(201);
    endpointA2Id = epA2Res.body.endpoint.id;

    // Register User B
    const userBEmail = `endpoint-get-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
      .send({ name: "Project B" });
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
        `/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`,
      );

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Validation", () => {
    it("rejects invalid project UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("rejects invalid endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });
  });

  describe("Authorization and not-found behavior", () => {
    it("returns HTTP 404 when project does not exist", async () => {
      const nonexistentProjectId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns identical HTTP 404 when project belongs to another user", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectBId}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint does not exist", async () => {
      const nonexistentEndpointId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint belongs to another project of the same user", async () => {
      // endpointA2Id belongs to projectA2Id, querying under projectA1Id must fail
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA2Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint belongs to another user's project", async () => {
      // endpointBId belongs to User B's projectBId, querying under User A's projectA1Id must fail
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });
  });

  describe("Successful retrieval", () => {
    it("returns HTTP 200 with exactly the seven specified endpoint fields", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty("endpoint");

      const { endpoint } = res.body;

      // Verify exact keys present
      expect(Object.keys(endpoint).sort()).toEqual([
        "createdAt",
        "id",
        "isEnabled",
        "name",
        "projectId",
        "publicId",
        "updatedAt",
      ]);

      expect(endpoint.id).toBe(endpointA1Id);
      expect(endpoint.projectId).toBe(projectA1Id);
      expect(endpoint.name).toBe("Endpoint Alpha");
      expect(endpoint.publicId).toBe(endpointA1PublicId);
      expect(endpoint.publicId).toMatch(/^ep_[A-Za-z0-9_-]{22}$/);
      expect(endpoint.isEnabled).toBe(true);
      expect(new Date(endpoint.createdAt).toISOString()).toBe(endpoint.createdAt);
      expect(new Date(endpoint.updatedAt).toISOString()).toBe(endpoint.updatedAt);
    });
  });
});

describeWithDatabase("Endpoint Update Endpoint (PATCH /api/projects/:projectId/endpoints/:endpointId)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // Primary test user
  let userAId: string;
  let userACookie: string;
  let projectA1Id: string;
  let projectA2Id: string;
  let endpointA1Id: string;
  let endpointA1PublicId: string;
  let endpointA2Id: string;
  let endpointA3Id: string;

  // Secondary test user for cross-user isolation
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;
  let endpointBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-endpoints-patch-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `endpoint-patch-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
    endpointA1PublicId = epA1Res.body.endpoint.publicId;

    // Create Endpoint A2 under Project A1 (sibling endpoint)
    const epA2Res = await request(app)
      .post(`/api/projects/${projectA1Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "Endpoint Alpha 2" });
    expect(epA2Res.status).toBe(201);
    endpointA2Id = epA2Res.body.endpoint.id;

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

    // Register User B
    const userBEmail = `endpoint-patch-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .send({ name: "Updated Name" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token")
        .send({ name: "Updated Name" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Path parameter validation", () => {
    it("rejects invalid project UUID with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Updated Name" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("rejects invalid endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid`)
        .set("Cookie", userACookie)
        .send({ name: "Updated Name" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });
  });

  describe("Request body validation", () => {
    it("rejects empty object payload with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("At least one field (name or isEnabled) must be provided");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("rejects endpoint name shorter than 3 characters with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "ab" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects endpoint name longer than 50 characters with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "a".repeat(51) });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at most 50 characters");
    });

    it("rejects explicitly empty endpoint name with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects endpoint name that is empty or whitespace-only with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "   " });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be at least 3 characters");
    });

    it("rejects non-string endpoint name with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: 123 });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Endpoint name must be a string");
    });

    it("rejects non-boolean isEnabled with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: "false" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("isEnabled must be a boolean");
    });

    it("rejects unexpected or server-managed properties with HTTP 400", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({
          name: "Valid Name",
          publicId: "ep_custom",
          id: "00000000-0000-0000-0000-000000000000",
          projectId: "00000000-0000-0000-0000-000000000000",
          extraField: "ignored",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.details).toEqual(expect.any(Array));
    });
  });

  describe("Authorization and not-found behavior", () => {
    it("returns HTTP 404 when project does not exist", async () => {
      const nonexistentProjectId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .patch(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Updated Name" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns identical HTTP 404 when project belongs to another user", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectBId}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie)
        .send({ name: "Hijacked Name" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint does not exist", async () => {
      const nonexistentEndpointId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}`)
        .set("Cookie", userACookie)
        .send({ name: "Updated Name" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint belongs to another project of the same user", async () => {
      // endpointA3Id belongs to projectA2Id, updating under projectA1Id must fail
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA3Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Cross Project Update" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns HTTP 404 when endpoint belongs to another user's project", async () => {
      // endpointBId belongs to User B's projectBId, updating under User A's projectA1Id must fail
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie)
        .send({ name: "Cross User Update" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });
  });

  describe("Successful updates", () => {
    it("updates name only while preserving isEnabled and other fields", async () => {
      const [beforeEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Renamed Endpoint Alpha 1" });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty("endpoint");

      const { endpoint } = res.body;
      expect(endpoint.id).toBe(endpointA1Id);
      expect(endpoint.projectId).toBe(projectA1Id);
      expect(endpoint.name).toBe("Renamed Endpoint Alpha 1");
      expect(endpoint.publicId).toBe(endpointA1PublicId);
      expect(endpoint.isEnabled).toBe(true);
      expect(endpoint.createdAt).toBe(beforeEndpoint.createdAt.toISOString());
      expect(new Date(endpoint.updatedAt).getTime()).toBeGreaterThanOrEqual(
        beforeEndpoint.updatedAt.getTime(),
      );

      // Verify exact keys present
      expect(Object.keys(endpoint).sort()).toEqual([
        "createdAt",
        "id",
        "isEnabled",
        "name",
        "projectId",
        "publicId",
        "updatedAt",
      ]);

      // Direct database verification
      const [dbEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(dbEndpoint.name).toBe("Renamed Endpoint Alpha 1");
      expect(dbEndpoint.isEnabled).toBe(true);
      expect(dbEndpoint.publicId).toBe(endpointA1PublicId);
    });

    it("disables an enabled endpoint (isEnabled: false)", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: false });

      expect(res.status).toBe(200);
      expect(res.body.endpoint.isEnabled).toBe(false);
      expect(res.body.endpoint.name).toBe("Renamed Endpoint Alpha 1");

      const [dbEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(dbEndpoint.isEnabled).toBe(false);
    });

    it("re-enables a disabled endpoint (isEnabled: true)", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ isEnabled: true });

      expect(res.status).toBe(200);
      expect(res.body.endpoint.isEnabled).toBe(true);

      const [dbEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(dbEndpoint.isEnabled).toBe(true);
    });

    it("updates both name and isEnabled simultaneously", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Fully Updated Endpoint", isEnabled: false });

      expect(res.status).toBe(200);
      expect(res.body.endpoint.name).toBe("Fully Updated Endpoint");
      expect(res.body.endpoint.isEnabled).toBe(false);

      const [dbEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(dbEndpoint.name).toBe("Fully Updated Endpoint");
      expect(dbEndpoint.isEnabled).toBe(false);
    });

    it("updates updatedAt timestamp even when values are unchanged", async () => {
      const [beforeEndpoint] = await connection.db
        .select({ updatedAt: endpoints.updatedAt })
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));

      // Small delay to ensure timestamp resolution difference
      await new Promise((resolve) => setTimeout(resolve, 50));

      const res = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie)
        .send({ name: "Fully Updated Endpoint", isEnabled: false });

      expect(res.status).toBe(200);

      const [afterEndpoint] = await connection.db
        .select({ updatedAt: endpoints.updatedAt })
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));

      expect(afterEndpoint.updatedAt.getTime()).toBeGreaterThan(
        beforeEndpoint.updatedAt.getTime(),
      );
      expect(new Date(res.body.endpoint.updatedAt).getTime()).toBe(
        afterEndpoint.updatedAt.getTime(),
      );
      expect(res.body.endpoint.updatedAt).toBe(
        afterEndpoint.updatedAt.toISOString(),
      );
    });

    it("preserves untouched endpoints across project and database", async () => {
      // Endpoint A2 in same project
      const [epA2] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA2Id));
      expect(epA2.name).toBe("Endpoint Alpha 2");
      expect(epA2.isEnabled).toBe(true);

      // Endpoint A3 in User A's second project
      const [epA3] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA3Id));
      expect(epA3.name).toBe("Endpoint Alpha 3");
      expect(epA3.isEnabled).toBe(true);

      // Endpoint B in User B's project
      const [epB] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointBId));
      expect(epB.name).toBe("Endpoint Beta");
      expect(epB.isEnabled).toBe(true);
    });
  });
});

describeWithDatabase("Endpoint Deletion Endpoint (DELETE /api/projects/:projectId/endpoints/:endpointId)", () => {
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

  // Secondary test user for isolation tests
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;
  let endpointBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-endpoints-delete-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `endpoint-del-a-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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

    // Create Endpoint A1 under Project A1 (primary deletion target)
    const epA1Res = await request(app)
      .post(`/api/projects/${projectA1Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "Endpoint Alpha 1" });
    expect(epA1Res.status).toBe(201);
    endpointA1Id = epA1Res.body.endpoint.id;

    // Create Endpoint A2 under Project A1 (sibling endpoint)
    const epA2Res = await request(app)
      .post(`/api/projects/${projectA1Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "Endpoint Alpha 2" });
    expect(epA2Res.status).toBe(201);
    endpointA2Id = epA2Res.body.endpoint.id;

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

    // Register User B
    const userBEmail = `endpoint-del-b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`;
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
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("rejects request with invalid session token with HTTP 401", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Path parameter validation", () => {
    it("rejects invalid project UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(`/api/projects/not-a-valid-uuid/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });

    it("rejects invalid endpoint UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/not-a-valid-uuid`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid endpoint ID format");
      expect(res.body.details).toEqual(expect.any(Array));
    });
  });

  describe("Authorization and not-found masking", () => {
    it("returns generic HTTP 404 when project does not exist and preserves endpoint in PostgreSQL", async () => {
      const nonexistentProjectId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .delete(`/api/projects/${nonexistentProjectId}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Verify endpoint still exists in PostgreSQL
      const [ep] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(ep).toBeDefined();
    });

    it("returns identical generic HTTP 404 when project belongs to another user and preserves endpoint in PostgreSQL", async () => {
      // User A attempts to delete User B's endpoint
      const resA = await request(app)
        .delete(`/api/projects/${projectBId}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie);

      expect(resA.status).toBe(404);
      expect(resA.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Verify User B's endpoint still exists in PostgreSQL
      const [epB] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointBId));
      expect(epB).toBeDefined();

      // User B attempts to delete User A's endpoint
      const resB = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userBCookie);

      expect(resB.status).toBe(404);
      expect(resB.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Verify User A's endpoint still exists in PostgreSQL
      const [epA] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(epA).toBeDefined();
    });

    it("returns generic HTTP 404 when endpoint does not exist", async () => {
      const nonexistentEndpointId = "00000000-0000-0000-0000-000000000000";
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${nonexistentEndpointId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("returns generic HTTP 404 when endpoint belongs to another project of the same user and preserves endpoint in PostgreSQL", async () => {
      // endpointA3Id belongs to projectA2Id, deleting under projectA1Id must fail
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA3Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Verify endpointA3Id still exists in PostgreSQL
      const [epA3] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA3Id));
      expect(epA3).toBeDefined();
    });

    it("returns generic HTTP 404 when endpoint belongs to another user's project and preserves endpoint in PostgreSQL", async () => {
      // endpointBId belongs to projectBId (User B), deleting under User A's projectA1Id must fail
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointBId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Verify endpointBId still exists in PostgreSQL
      const [epB] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointBId));
      expect(epB).toBeDefined();
    });
  });

  describe("Successful deletion", () => {
    it("allows owner to delete endpoint, returning HTTP 204 with empty body, and removes endpoint from PostgreSQL", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${endpointA1Id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(204);
      expect(res.body).toEqual({});
      expect(res.text).toBe("");

      // Verify endpoint row is removed from PostgreSQL
      const rows = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA1Id));
      expect(rows.length).toBe(0);
    });

    it("returns HTTP 404 on subsequent GET, PATCH, and DELETE requests for the deleted endpoint", async () => {
      // Create a fresh endpoint to delete
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint For Subsequent Requests" });
      expect(createRes.status).toBe(201);
      const targetEndpointId = createRes.body.endpoint.id;

      // Delete the endpoint
      const deleteRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie);
      expect(deleteRes.status).toBe(204);

      // Subsequent GET
      const getRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie);
      expect(getRes.status).toBe(404);
      expect(getRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Subsequent PATCH
      const patchRes = await request(app)
        .patch(`/api/projects/${projectA1Id}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie)
        .send({ name: "Ghost Rename" });
      expect(patchRes.status).toBe(404);
      expect(patchRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });

      // Subsequent DELETE
      const repeatedDeleteRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie);
      expect(repeatedDeleteRes.status).toBe(404);
      expect(repeatedDeleteRes.body).toEqual({
        error: "Not Found",
        message: "Resource not found",
      });
    });

    it("excludes deleted endpoint from endpoint collection listing while preserving sibling endpoints", async () => {
      // Create a separate fresh endpoint to delete
      const createRes = await request(app)
        .post(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Endpoint For Collection Exclusion" });
      expect(createRes.status).toBe(201);
      const targetEndpointId = createRes.body.endpoint.id;

      // Delete the target endpoint
      const deleteRes = await request(app)
        .delete(`/api/projects/${projectA1Id}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie);
      expect(deleteRes.status).toBe(204);

      const listRes = await request(app)
        .get(`/api/projects/${projectA1Id}/endpoints`)
        .set("Cookie", userACookie);

      expect(listRes.status).toBe(200);
      expect(Array.isArray(listRes.body.endpoints)).toBe(true);
      const ids = listRes.body.endpoints.map((ep: { id: string }) => ep.id);
      expect(ids).not.toContain(targetEndpointId);
      expect(ids).toContain(endpointA2Id);

      // Verify sibling endpoint in PostgreSQL is unchanged
      const [epA2] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointA2Id));
      expect(epA2).toBeDefined();
      expect(epA2.name).toBe("Endpoint Alpha 2");
    });
  });

  describe("Cascade behavior", () => {
    it("cascades deletion across routes, scenarios, conditions, API keys, CORS, and request history, while preserving sibling endpoints and project usage records", async () => {
      // 1. Create a dedicated project for the cascade test
      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Cascade Test Project" });
      expect(projRes.status).toBe(201);
      const cascadeProjectId = projRes.body.project.id;

      // 2. Create the target endpoint under this project
      const targetEpRes = await request(app)
        .post(`/api/projects/${cascadeProjectId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Cascade Target Endpoint" });
      expect(targetEpRes.status).toBe(201);
      const targetEndpointId = targetEpRes.body.endpoint.id;

      // 3. Create a sibling endpoint under the same project
      const siblingEpRes = await request(app)
        .post(`/api/projects/${cascadeProjectId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Cascade Sibling Endpoint" });
      expect(siblingEpRes.status).toBe(201);
      const siblingEndpointId = siblingEpRes.body.endpoint.id;

      // 4. Seed dependent records for the target endpoint
      // Route
      const [targetRoute] = await connection.db
        .insert(routes)
        .values({
          endpointId: targetEndpointId,
          method: "GET",
          path: "/target-path",
        })
        .returning();
      expect(targetRoute).toBeDefined();

      // Scenario
      const [targetScenario] = await connection.db
        .insert(scenarios)
        .values({
          routeId: targetRoute.id,
          name: "default",
          isDefault: true,
          statusCode: 200,
        })
        .returning();
      expect(targetScenario).toBeDefined();

      // Scenario condition
      const [targetCondition] = await connection.db
        .insert(scenarioConditions)
        .values({
          scenarioId: targetScenario.id,
          source: "query",
          property: "filter",
          operator: "equals",
          value: "active",
        })
        .returning();
      expect(targetCondition).toBeDefined();

      // API key
      const [targetApiKey] = await connection.db
        .insert(apiKeys)
        .values({
          endpointId: targetEndpointId,
          name: "Target API Key",
          keyHash: `hash-target-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          keyPrefix: "sh_tgt_",
        })
        .returning();
      expect(targetApiKey).toBeDefined();

      // Endpoint CORS
      const [targetCors] = await connection.db
        .insert(endpointCors)
        .values({
          endpointId: targetEndpointId,
          origin: "https://target-example.com",
        })
        .returning();
      expect(targetCors).toBeDefined();

      // Request history referencing the target endpoint
      const [targetHistory] = await connection.db
        .insert(requestHistory)
        .values({
          projectId: cascadeProjectId,
          endpointId: targetEndpointId,
          routeId: targetRoute.id,
          scenarioId: targetScenario.id,
          httpMethod: "GET",
          path: "/target-path",
          statusCode: 200,
          durationMs: 15,
          matched: true,
        })
        .returning();
      expect(targetHistory).toBeDefined();

      // 5. Seed dependent records for the sibling endpoint
      // Sibling route
      const [siblingRoute] = await connection.db
        .insert(routes)
        .values({
          endpointId: siblingEndpointId,
          method: "POST",
          path: "/sibling-path",
        })
        .returning();
      expect(siblingRoute).toBeDefined();

      // Sibling scenario
      const [siblingScenario] = await connection.db
        .insert(scenarios)
        .values({
          routeId: siblingRoute.id,
          name: "default",
          isDefault: true,
          statusCode: 201,
        })
        .returning();
      expect(siblingScenario).toBeDefined();

      // Sibling API key
      const [siblingApiKey] = await connection.db
        .insert(apiKeys)
        .values({
          endpointId: siblingEndpointId,
          name: "Sibling API Key",
          keyHash: `hash-sibling-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          keyPrefix: "sh_sib_",
        })
        .returning();
      expect(siblingApiKey).toBeDefined();

      // Sibling CORS
      const [siblingCors] = await connection.db
        .insert(endpointCors)
        .values({
          endpointId: siblingEndpointId,
          origin: "https://sibling-example.com",
        })
        .returning();
      expect(siblingCors).toBeDefined();

      // Sibling request history
      const [siblingHistory] = await connection.db
        .insert(requestHistory)
        .values({
          projectId: cascadeProjectId,
          endpointId: siblingEndpointId,
          routeId: siblingRoute.id,
          scenarioId: siblingScenario.id,
          httpMethod: "POST",
          path: "/sibling-path",
          statusCode: 201,
          durationMs: 20,
          matched: true,
        })
        .returning();
      expect(siblingHistory).toBeDefined();

      // 6. Seed project-level usage record
      const [projectUsage] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: cascadeProjectId,
          periodStart: new Date(),
          periodEnd: new Date(Date.now() + 30 * 24 * 3600 * 1000),
          requestCount: 42,
          quotaLimit: 10000,
        })
        .returning();
      expect(projectUsage).toBeDefined();

      // 7. Execute endpoint deletion on target endpoint
      const delRes = await request(app)
        .delete(`/api/projects/${cascadeProjectId}/endpoints/${targetEndpointId}`)
        .set("Cookie", userACookie);
      expect(delRes.status).toBe(204);

      // 8. Verify all target endpoint dependent records were cascaded
      const dbTargetEndpoints = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, targetEndpointId));
      expect(dbTargetEndpoints.length).toBe(0);

      const dbTargetRoutes = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, targetRoute.id));
      expect(dbTargetRoutes.length).toBe(0);

      const dbTargetScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.id, targetScenario.id));
      expect(dbTargetScenarios.length).toBe(0);

      const dbTargetConditions = await connection.db
        .select()
        .from(scenarioConditions)
        .where(eq(scenarioConditions.id, targetCondition.id));
      expect(dbTargetConditions.length).toBe(0);

      const dbTargetApiKeys = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, targetApiKey.id));
      expect(dbTargetApiKeys.length).toBe(0);

      const dbTargetCors = await connection.db
        .select()
        .from(endpointCors)
        .where(eq(endpointCors.id, targetCors.id));
      expect(dbTargetCors.length).toBe(0);

      const dbTargetHistory = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, targetHistory.id));
      expect(dbTargetHistory.length).toBe(0);

      // 9. Verify sibling endpoint and all its dependent data remain intact
      const dbSiblingEndpoints = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, siblingEndpointId));
      expect(dbSiblingEndpoints.length).toBe(1);

      const dbSiblingRoutes = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, siblingRoute.id));
      expect(dbSiblingRoutes.length).toBe(1);

      const dbSiblingScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.id, siblingScenario.id));
      expect(dbSiblingScenarios.length).toBe(1);

      const dbSiblingApiKeys = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, siblingApiKey.id));
      expect(dbSiblingApiKeys.length).toBe(1);

      const dbSiblingCors = await connection.db
        .select()
        .from(endpointCors)
        .where(eq(endpointCors.id, siblingCors.id));
      expect(dbSiblingCors.length).toBe(1);

      const dbSiblingHistory = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, siblingHistory.id));
      expect(dbSiblingHistory.length).toBe(1);

      // 10. Verify project-level usage record remains untouched
      const dbProjectUsage = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.id, projectUsage.id));
      expect(dbProjectUsage.length).toBe(1);
      expect(dbProjectUsage[0].requestCount).toBe(42);
      expect(dbProjectUsage[0].quotaLimit).toBe(10000);
    });
  });
});
