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
import { calculateMonthlyQuotaPeriod } from "../quota/quota.service.js";
import { DEFAULT_QUOTA_LIMIT } from "../quota/quota.types.js";

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase("Project Management Endpoints", () => {
  let connection: DatabaseConnection;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-projects-integration-tests",
      google: null,
    });

    // Auth rate limiting is disabled on this shared project-management fixture so
    // setup user registrations across suites do not trip the 10-per-300s sign-up cap.
    app = createApp({
      auth,
      db: connection.db,
      authRateLimit: { enabled: false },
    });
  });

  afterAll(async () => {
    if (connection) {
      await connection.close();
    }
  });

  describe("POST /api/projects", () => {
    let testUserId: string;
    const testEmail = `project-create-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    const testPassword = "Password123!";
    const testName = "Project Creation User";
    let sessionCookie = "";

    beforeAll(async () => {
      // Register a test user to obtain an authenticated session
      const signUpRes = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: testEmail,
          password: testPassword,
          name: testName,
        });

      expect(signUpRes.status).toBe(200);
      sessionCookie = extractCookies(signUpRes);
      testUserId = signUpRes.body.user.id;
      expect(testUserId).toBeDefined();
    });

    afterAll(async () => {
      if (connection && testUserId) {
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app)
        .post("/api/projects")
        .send({ name: "Unauthenticated Project" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", "better-auth.session_token=invalid-token-value-12345")
        .send({ name: "Invalid Auth Project" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. creates project with HTTP 201 on valid authentication and name", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "My First Project" });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty("project");
      expect(res.body.project).toMatchObject({
        name: "My First Project",
        ownerId: testUserId,
      });
      expect(res.body.project.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(res.body.project.createdAt).toBeDefined();
      expect(res.body.project.updatedAt).toBeDefined();
    });

    it("4. persists the created project in PostgreSQL and 5. verifies authenticated user is ownerId", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "Persisted Project" });

      expect(res.status).toBe(201);
      const createdId = res.body.project.id;

      // Verify row exists in PostgreSQL public.projects table
      const [dbProject] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, createdId));

      expect(dbProject).toBeDefined();
      expect(dbProject.id).toBe(createdId);
      expect(dbProject.name).toBe("Persisted Project");
      expect(dbProject.ownerId).toBe(testUserId);
    });

    it("6. rejects missing, empty, whitespace-only, non-string, and over-100-character names with HTTP 400", async () => {
      // Missing name
      const missingRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({});
      expect(missingRes.status).toBe(400);
      expect(missingRes.body.error).toBe("Bad Request");

      // Empty name
      const emptyRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "" });
      expect(emptyRes.status).toBe(400);
      expect(emptyRes.body.error).toBe("Bad Request");

      // Whitespace-only name
      const whitespaceRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "   \t\n   " });
      expect(whitespaceRes.status).toBe(400);
      expect(whitespaceRes.body.error).toBe("Bad Request");

      // Non-string name (number)
      const numberRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: 12345 });
      expect(numberRes.status).toBe(400);
      expect(numberRes.body.error).toBe("Bad Request");

      // Non-string name (boolean)
      const boolRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: false });
      expect(boolRes.status).toBe(400);
      expect(boolRes.body.error).toBe("Bad Request");

      // Non-string name (null)
      const nullRes = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: null });
      expect(nullRes.status).toBe(400);
      expect(nullRes.body.error).toBe("Bad Request");

      // Over-100-character name (101 characters)
      const over100Res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "A".repeat(101) });
      expect(over100Res.status).toBe(400);
      expect(over100Res.body.error).toBe("Bad Request");

      // Exactly 100-character name (should succeed)
      const exact100Res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "B".repeat(100) });
      expect(exact100Res.status).toBe(201);
      expect(exact100Res.body.project.name).toBe("B".repeat(100));
    });

    it("7. rejects an additional ownerId property with HTTP 400", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({
          name: "Spoofed Owner Project",
          ownerId: "00000000-0000-0000-0000-000000000000",
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("7b. rejects any other unrecognized properties with HTTP 400", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({
          name: "Extra Property Project",
          is_enabled: true,
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
    });

    it("8. trims surrounding whitespace from project name", async () => {
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "   Trimmed Name Test   " });

      expect(res.status).toBe(201);
      expect(res.body.project.name).toBe("Trimmed Name Test");

      // Verify stored name in PostgreSQL is also trimmed
      const [dbProject] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, res.body.project.id));
      expect(dbProject.name).toBe("Trimmed Name Test");
    });

    it("9. cleans up the created project when the test user is deleted through CASCADE", async () => {
      // Create a project for this user
      const res = await request(app)
        .post("/api/projects")
        .set("Cookie", sessionCookie)
        .send({ name: "Cascade Cleanup Project" });

      expect(res.status).toBe(201);
      const projectId = res.body.project.id;

      // Verify it exists in DB
      const beforeDelete = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId));
      expect(beforeDelete).toHaveLength(1);

      // Delete the test user in PostgreSQL
      await connection.db.delete(user).where(eq(user.id, testUserId));

      // Verify that the project was deleted via PostgreSQL ON DELETE CASCADE
      const afterDelete = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId));
      expect(afterDelete).toHaveLength(0);

      // Clear testUserId so afterAll does not attempt duplicate deletion
      testUserId = "";
    });
  });

  describe("GET /api/projects", () => {
    let userAId: string;
    let userACookie = "";
    const userAEmail = `project-user-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let userBId: string;
    let userBCookie = "";
    const userBEmail = `project-user-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    beforeAll(async () => {
      // Register User A
      const signUpResA = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userAEmail,
          password: "Password123!",
          name: "User Alpha",
        });
      expect(signUpResA.status).toBe(200);
      userACookie = extractCookies(signUpResA);
      userAId = signUpResA.body.user.id;

      // Register User B
      const signUpResB = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userBEmail,
          password: "Password123!",
          name: "User Beta",
        });
      expect(signUpResB.status).toBe(200);
      userBCookie = extractCookies(signUpResB);
      userBId = signUpResB.body.user.id;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app).get("/api/projects");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .get("/api/projects")
        .set("Cookie", "better-auth.session_token=invalid-token-value-99999");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. returns empty projects array with HTTP 200 for user with no projects", async () => {
      const res = await request(app)
        .get("/api/projects")
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projects: [],
        pagination: { limit: 50, offset: 0, total: 0, hasMore: false },
      });
    });

    it("4, 5, 7. returns all projects belonging to user, sorted newest first, with all five fields and correct types", async () => {
      // User A creates Project 1
      const p1Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Project First" });
      expect(p1Res.status).toBe(201);
      const project1 = p1Res.body.project;

      // Small delay to ensure distinct createdAt timestamps
      await new Promise((resolve) => setTimeout(resolve, 50));

      // User A creates Project 2
      const p2Res = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Project Second" });
      expect(p2Res.status).toBe(201);
      const project2 = p2Res.body.project;

      // Fetch projects for User A
      const listRes = await request(app)
        .get("/api/projects")
        .set("Cookie", userACookie);

      expect(listRes.status).toBe(200);
      expect(listRes.body).toHaveProperty("projects");
      expect(Array.isArray(listRes.body.projects)).toBe(true);
      expect(listRes.body.projects).toHaveLength(2);

      // Verify sorting: newest first (project2 before project1)
      expect(listRes.body.projects[0].id).toBe(project2.id);
      expect(listRes.body.projects[1].id).toBe(project1.id);

      const time0 = new Date(listRes.body.projects[0].createdAt).getTime();
      const time1 = new Date(listRes.body.projects[1].createdAt).getTime();
      expect(time0).toBeGreaterThanOrEqual(time1);

      // Verify all 5 expected fields and types for each project
      for (const p of listRes.body.projects) {
        expect(p).toHaveProperty("id");
        expect(typeof p.id).toBe("string");
        expect(p.id).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
        );

        expect(p).toHaveProperty("name");
        expect(typeof p.name).toBe("string");

        expect(p).toHaveProperty("ownerId");
        expect(p.ownerId).toBe(userAId);

        expect(p).toHaveProperty("createdAt");
        expect(typeof p.createdAt).toBe("string");
        expect(!isNaN(Date.parse(p.createdAt))).toBe(true);

        expect(p).toHaveProperty("updatedAt");
        expect(typeof p.updatedAt).toBe("string");
        expect(!isNaN(Date.parse(p.updatedAt))).toBe(true);
      }
    });

    it("6. enforces strict two-user ownership isolation", async () => {
      // User B creates a project
      const bRes = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Beta Project Only" });
      expect(bRes.status).toBe(201);
      const userBProject = bRes.body.project;

      // User A queries their projects
      const userAList = await request(app)
        .get("/api/projects")
        .set("Cookie", userACookie);

      expect(userAList.status).toBe(200);
      expect(userAList.body.projects).toHaveLength(2);
      // Ensure none of User A's projects belong to User B
      for (const p of userAList.body.projects) {
        expect(p.ownerId).toBe(userAId);
        expect(p.id).not.toBe(userBProject.id);
        expect(p.name).not.toBe("Beta Project Only");
      }

      // User B queries their projects
      const userBList = await request(app)
        .get("/api/projects")
        .set("Cookie", userBCookie);

      expect(userBList.status).toBe(200);
      expect(userBList.body.projects).toHaveLength(1);
      expect(userBList.body.projects[0].id).toBe(userBProject.id);
      expect(userBList.body.projects[0].name).toBe("Beta Project Only");
      expect(userBList.body.projects[0].ownerId).toBe(userBId);
    });
  });

  describe("GET /api/projects/:projectId", () => {
    let userAId: string;
    let userACookie = "";
    const userAEmail = `project-get-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let userBId: string;
    let userBCookie = "";
    const userBEmail = `project-get-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let projectA: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };
    let projectB: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };

    beforeAll(async () => {
      // Register User A
      const signUpResA = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userAEmail,
          password: "Password123!",
          name: "User Alpha Direct",
        });
      expect(signUpResA.status).toBe(200);
      userACookie = extractCookies(signUpResA);
      userAId = signUpResA.body.user.id;

      // Register User B
      const signUpResB = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userBEmail,
          password: "Password123!",
          name: "User Beta Direct",
        });
      expect(signUpResB.status).toBe(200);
      userBCookie = extractCookies(signUpResB);
      userBId = signUpResB.body.user.id;

      // Create Project for User A
      const createResA = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Direct Project" });
      expect(createResA.status).toBe(201);
      projectA = createResA.body.project;

      // Create Project for User B
      const createResB = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Beta Direct Project" });
      expect(createResB.status).toBe(201);
      projectB = createResB.body.project;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app).get(`/api/projects/${projectA.id}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set("Cookie", "better-auth.session_token=invalid-session-token-abc");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. rejects malformed UUID path parameters with HTTP 400", async () => {
      const res = await request(app)
        .get("/api/projects/not-a-valid-uuid")
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(Array.isArray(res.body.details)).toBe(true);

      const numericRes = await request(app)
        .get("/api/projects/12345")
        .set("Cookie", userACookie);

      expect(numericRes.status).toBe(400);
      expect(numericRes.body.error).toBe("Bad Request");
      expect(numericRes.body.message).toBe("Invalid project ID format");
    });

    it("4. returns HTTP 404 for valid but nonexistent UUID", async () => {
      const nonExistentId = "a0000000-0000-4000-8000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${nonExistentId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("5. returns HTTP 404 when accessing another user's project (ownership isolation)", async () => {
      // User B attempts to access User A's project
      const resB = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set("Cookie", userBCookie);

      expect(resB.status).toBe(404);
      expect(resB.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // User A attempts to access User B's project
      const resA = await request(app)
        .get(`/api/projects/${projectB.id}`)
        .set("Cookie", userACookie);

      expect(resA.status).toBe(404);
      expect(resA.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("6. allows authenticated owner to retrieve their project with HTTP 200", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);

      // Verify wrapped project object matches exactly
      expect(res.body).toEqual({
        project: {
          id: projectA.id,
          name: projectA.name,
          ownerId: userAId,
          createdAt: projectA.createdAt,
          updatedAt: projectA.updatedAt,
        },
      });

      // Verify individual fields, formats, and types
      expect(typeof res.body.project.id).toBe("string");
      expect(res.body.project.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(typeof res.body.project.name).toBe("string");
      expect(res.body.project.name).toBe("Alpha Direct Project");
      expect(res.body.project.ownerId).toBe(userAId);
      expect(typeof res.body.project.createdAt).toBe("string");
      expect(!isNaN(Date.parse(res.body.project.createdAt))).toBe(true);
      expect(typeof res.body.project.updatedAt).toBe("string");
      expect(!isNaN(Date.parse(res.body.project.updatedAt))).toBe(true);
    });
  });

  describe("PATCH /api/projects/:projectId", () => {
    let userAId: string;
    let userACookie = "";
    const userAEmail = `project-patch-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let userBId: string;
    let userBCookie = "";
    const userBEmail = `project-patch-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let projectA: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };
    let projectB: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };

    beforeAll(async () => {
      // Register User A
      const signUpResA = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userAEmail,
          password: "Password123!",
          name: "User Alpha Patch",
        });
      expect(signUpResA.status).toBe(200);
      userACookie = extractCookies(signUpResA);
      userAId = signUpResA.body.user.id;

      // Register User B
      const signUpResB = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userBEmail,
          password: "Password123!",
          name: "User Beta Patch",
        });
      expect(signUpResB.status).toBe(200);
      userBCookie = extractCookies(signUpResB);
      userBId = signUpResB.body.user.id;

      // Create Project for User A
      const createResA = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Project Initial" });
      expect(createResA.status).toBe(201);
      projectA = createResA.body.project;

      // Create Project for User B
      const createResB = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Beta Project Initial" });
      expect(createResB.status).toBe(201);
      projectB = createResB.body.project;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .send({ name: "Unauthenticated Update" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token")
        .send({ name: "Invalid Auth Update" });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. rejects malformed UUID path parameters with HTTP 400", async () => {
      const res = await request(app)
        .patch("/api/projects/not-a-valid-uuid")
        .set("Cookie", userACookie)
        .send({ name: "Valid Name" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(Array.isArray(res.body.details)).toBe(true);

      const numericRes = await request(app)
        .patch("/api/projects/12345")
        .set("Cookie", userACookie)
        .send({ name: "Valid Name" });

      expect(numericRes.status).toBe(400);
      expect(numericRes.body.error).toBe("Bad Request");
      expect(numericRes.body.message).toBe("Invalid project ID format");
    });

    it("4. rejects missing, empty, whitespace-only, non-string, and over-100-character names with HTTP 400", async () => {
      // Missing name
      const missingRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({});
      expect(missingRes.status).toBe(400);
      expect(missingRes.body.error).toBe("Bad Request");

      // Empty name
      const emptyRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "" });
      expect(emptyRes.status).toBe(400);
      expect(emptyRes.body.error).toBe("Bad Request");

      // Whitespace-only name
      const wsRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "   " });
      expect(wsRes.status).toBe(400);
      expect(wsRes.body.error).toBe("Bad Request");

      // Non-string name (number)
      const numRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: 12345 });
      expect(numRes.status).toBe(400);
      expect(numRes.body.error).toBe("Bad Request");

      // Non-string name (boolean)
      const boolRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: true });
      expect(boolRes.status).toBe(400);
      expect(boolRes.body.error).toBe("Bad Request");

      // Over 100 characters
      const longRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "a".repeat(101) });
      expect(longRes.status).toBe(400);
      expect(longRes.body.error).toBe("Bad Request");
    });

    it("5. rejects unexpected properties and injected ownerId with HTTP 400", async () => {
      // Injected ownerId
      const ownerRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "Renamed", ownerId: userBId });
      expect(ownerRes.status).toBe(400);
      expect(ownerRes.body.error).toBe("Bad Request");

      // Extra property
      const extraRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "Renamed", extraField: "not-allowed" });
      expect(extraRes.status).toBe(400);
      expect(extraRes.body.error).toBe("Bad Request");
    });

    it("6. trims surrounding whitespace and persists the updated name", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "   Trimmed Patch Test   " });

      expect(res.status).toBe(200);
      expect(res.body.project.name).toBe("Trimmed Patch Test");

      // Verify PostgreSQL database row has trimmed name
      const [dbRow] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectA.id));
      expect(dbRow.name).toBe("Trimmed Patch Test");
    });

    it("7. returns HTTP 404 for valid but nonexistent UUID", async () => {
      const nonExistentId = "a0000000-0000-4000-8000-000000000000";
      const res = await request(app)
        .patch(`/api/projects/${nonExistentId}`)
        .set("Cookie", userACookie)
        .send({ name: "Ghost Project" });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("8. returns HTTP 404 when attempting to update another user's project without modifying original", async () => {
      // User B attempts to patch User A's project
      const resB = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userBCookie)
        .send({ name: "Hijacked by User B" });

      expect(resB.status).toBe(404);
      expect(resB.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Verify Project A in PostgreSQL was NOT modified
      const [dbRowA] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectA.id));
      expect(dbRowA.name).toBe("Trimmed Patch Test");

      // User A attempts to patch User B's project
      const resA = await request(app)
        .patch(`/api/projects/${projectB.id}`)
        .set("Cookie", userACookie)
        .send({ name: "Hijacked by User A" });

      expect(resA.status).toBe(404);
      expect(resA.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Verify Project B in PostgreSQL was NOT modified
      const [dbRowB] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectB.id));
      expect(dbRowB.name).toBe("Beta Project Initial");
    });

    it("9. allows owner to update project, returning 200, verifying all response fields, and preserving immutable fields", async () => {
      const res = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "Alpha Project Updated Successfully" });

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty("project");

      // Verify updated name
      expect(res.body.project.name).toBe("Alpha Project Updated Successfully");

      // Verify immutable fields are preserved
      expect(res.body.project.id).toBe(projectA.id);
      expect(res.body.project.ownerId).toBe(userAId);
      expect(res.body.project.createdAt).toBe(projectA.createdAt);

      // Verify all 5 expected fields and valid data types
      expect(typeof res.body.project.id).toBe("string");
      expect(res.body.project.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
      expect(typeof res.body.project.name).toBe("string");
      expect(typeof res.body.project.ownerId).toBe("string");
      expect(typeof res.body.project.createdAt).toBe("string");
      expect(!isNaN(Date.parse(res.body.project.createdAt))).toBe(true);
      expect(typeof res.body.project.updatedAt).toBe("string");
      expect(!isNaN(Date.parse(res.body.project.updatedAt))).toBe(true);

      // Verify updatedAt is greater than or equal to original updatedAt
      const updatedTime = new Date(res.body.project.updatedAt).getTime();
      const initialTime = new Date(projectA.updatedAt).getTime();
      expect(updatedTime).toBeGreaterThanOrEqual(initialTime);
    });

    it("10. updates updatedAt even when submitted name matches existing name", async () => {
      // First fetch current state
      const currentRes = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie);
      expect(currentRes.status).toBe(200);
      const previousUpdatedAt = currentRes.body.project.updatedAt;

      // Small delay to ensure measurable timestamp progression
      await new Promise((resolve) => setTimeout(resolve, 50));

      // Patch with identical name
      const patchRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: currentRes.body.project.name });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.project.name).toBe(currentRes.body.project.name);

      const newUpdatedAt = patchRes.body.project.updatedAt;
      expect(new Date(newUpdatedAt).getTime()).toBeGreaterThan(
        new Date(previousUpdatedAt).getTime(),
      );
    });
  });

  describe("DELETE /api/projects/:projectId", () => {
    let userAId: string;
    let userACookie = "";
    const userAEmail = `project-delete-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let userBId: string;
    let userBCookie = "";
    const userBEmail = `project-delete-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let projectA: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };
    let projectB: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };
    let projectCascade: { id: string; name: string; ownerId: string; createdAt: string; updatedAt: string };

    beforeAll(async () => {
      // Register User A
      const signUpResA = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userAEmail,
          password: "Password123!",
          name: "User Alpha Delete",
        });
      expect(signUpResA.status).toBe(200);
      userACookie = extractCookies(signUpResA);
      userAId = signUpResA.body.user.id;

      // Register User B
      const signUpResB = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userBEmail,
          password: "Password123!",
          name: "User Beta Delete",
        });
      expect(signUpResB.status).toBe(200);
      userBCookie = extractCookies(signUpResB);
      userBId = signUpResB.body.user.id;

      // Create primary project for User A
      const createResA = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Delete Target" });
      expect(createResA.status).toBe(201);
      projectA = createResA.body.project;

      // Create cascade test project for User A
      const createResCascade = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Cascade Target" });
      expect(createResCascade.status).toBe(201);
      projectCascade = createResCascade.body.project;

      // Create project for User B
      const createResB = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Beta Delete Target" });
      expect(createResB.status).toBe(201);
      projectB = createResB.body.project;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app).delete(`/api/projects/${projectA.id}`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA.id}`)
        .set("Cookie", "better-auth.session_token=invalid-cookie-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. rejects malformed UUID path parameters with HTTP 400", async () => {
      const res = await request(app)
        .delete("/api/projects/not-a-valid-uuid")
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("Bad Request");
      expect(res.body.message).toBe("Invalid project ID format");
      expect(Array.isArray(res.body.details)).toBe(true);

      const numericRes = await request(app)
        .delete("/api/projects/12345")
        .set("Cookie", userACookie);

      expect(numericRes.status).toBe(400);
      expect(numericRes.body.error).toBe("Bad Request");
      expect(numericRes.body.message).toBe("Invalid project ID format");
    });

    it("4. returns HTTP 404 for valid but nonexistent UUID", async () => {
      const nonExistentId = "a0000000-0000-4000-8000-000000000000";
      const res = await request(app)
        .delete(`/api/projects/${nonExistentId}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("5. enforces ownership isolation: returns HTTP 404 when attempting to delete another user's project without modifying it", async () => {
      // User B attempts to delete User A's project
      const resB = await request(app)
        .delete(`/api/projects/${projectA.id}`)
        .set("Cookie", userBCookie);

      expect(resB.status).toBe(404);
      expect(resB.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Verify Project A in PostgreSQL was NOT deleted
      const [dbRowA] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectA.id));
      expect(dbRowA).toBeDefined();
      expect(dbRowA.id).toBe(projectA.id);
      expect(dbRowA.name).toBe("Alpha Delete Target");

      // User A attempts to delete User B's project
      const resA = await request(app)
        .delete(`/api/projects/${projectB.id}`)
        .set("Cookie", userACookie);

      expect(resA.status).toBe(404);
      expect(resA.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Verify Project B in PostgreSQL was NOT deleted
      const [dbRowB] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectB.id));
      expect(dbRowB).toBeDefined();
      expect(dbRowB.id).toBe(projectB.id);
      expect(dbRowB.name).toBe("Beta Delete Target");
    });

    it("6. allows owner to delete project, returning 204 with empty body, and removes project from PostgreSQL", async () => {
      const res = await request(app)
        .delete(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(204);
      expect(res.body).toEqual({});
      expect(res.text).toBe("");

      // Verify Project A is removed from PostgreSQL
      const rows = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectA.id));
      expect(rows.length).toBe(0);
    });

    it("7. returns HTTP 404 on subsequent GET, PATCH, and DELETE requests for the deleted project", async () => {
      // Subsequent GET
      const getRes = await request(app)
        .get(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie);
      expect(getRes.status).toBe(404);
      expect(getRes.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Subsequent PATCH
      const patchRes = await request(app)
        .patch(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie)
        .send({ name: "Ghost Rename" });
      expect(patchRes.status).toBe(404);
      expect(patchRes.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });

      // Subsequent DELETE
      const deleteRes = await request(app)
        .delete(`/api/projects/${projectA.id}`)
        .set("Cookie", userACookie);
      expect(deleteRes.status).toBe(404);
      expect(deleteRes.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("8. excludes deleted project from the listing endpoint (GET /api/projects)", async () => {
      const listRes = await request(app)
        .get("/api/projects")
        .set("Cookie", userACookie);

      expect(listRes.status).toBe(200);
      expect(Array.isArray(listRes.body.projects)).toBe(true);
      const ids = listRes.body.projects.map((p: { id: string }) => p.id);
      expect(ids).not.toContain(projectA.id);
      // projectCascade should still be present
      expect(ids).toContain(projectCascade.id);
    });

    it("9. cascades deletion to representative direct and transitive dependent records, including request history and usage records", async () => {
      // 1. Direct child: endpoint
      const [ep] = await connection.db
        .insert(endpoints)
        .values({
          projectId: projectCascade.id,
          name: "Cascade Test Endpoint",
          publicId: `ep-del-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        })
        .returning();
      expect(ep).toBeDefined();

      // 2. Transitive child: route
      const [rt] = await connection.db
        .insert(routes)
        .values({
          endpointId: ep.id,
          method: "GET",
          path: "/cascade-target",
        })
        .returning();
      expect(rt).toBeDefined();

      // 3. Transitive grandchild: scenario
      const [sc] = await connection.db
        .insert(scenarios)
        .values({
          routeId: rt.id,
          name: "default",
          isDefault: true,
          statusCode: 200,
        })
        .returning();
      expect(sc).toBeDefined();

      // 4. Direct child: usage_records
      const [usage] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: projectCascade.id,
          periodStart: new Date(),
          periodEnd: new Date(Date.now() + 30 * 24 * 3600 * 1000),
          requestCount: 42,
          quotaLimit: 10000,
        })
        .returning();
      expect(usage).toBeDefined();

      // 5. Direct child: request_history (referencing project, endpoint, route, scenario)
      const [hist] = await connection.db
        .insert(requestHistory)
        .values({
          projectId: projectCascade.id,
          endpointId: ep.id,
          routeId: rt.id,
          scenarioId: sc.id,
          httpMethod: "GET",
          path: "/cascade-target",
          statusCode: 200,
          durationMs: 12,
          delayMs: 0,
          matched: true,
        })
        .returning();
      expect(hist).toBeDefined();

      // 6. Direct child of endpoint: api_keys
      const [apiKey] = await connection.db
        .insert(apiKeys)
        .values({
          endpointId: ep.id,
          name: "Cascade Test API Key",
          keyHash: `hash-del-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          keyPrefix: "sk_test_",
        })
        .returning();
      expect(apiKey).toBeDefined();

      // 7. Direct child of endpoint: endpoint_cors
      const [cors] = await connection.db
        .insert(endpointCors)
        .values({
          endpointId: ep.id,
          origin: "https://example.com",
          allowCredentials: true,
        })
        .returning();
      expect(cors).toBeDefined();

      // 8. Direct child of scenario: scenario_conditions
      const [condition] = await connection.db
        .insert(scenarioConditions)
        .values({
          scenarioId: sc.id,
          source: "query",
          property: "role",
          operator: "equals",
          value: "admin",
        })
        .returning();
      expect(condition).toBeDefined();

      // Verify all records exist prior to deletion
      const preEp = await connection.db.select().from(endpoints).where(eq(endpoints.id, ep.id));
      expect(preEp.length).toBe(1);
      const preRt = await connection.db.select().from(routes).where(eq(routes.id, rt.id));
      expect(preRt.length).toBe(1);
      const preSc = await connection.db.select().from(scenarios).where(eq(scenarios.id, sc.id));
      expect(preSc.length).toBe(1);
      const preUsage = await connection.db.select().from(usageRecords).where(eq(usageRecords.id, usage.id));
      expect(preUsage.length).toBe(1);
      const preHist = await connection.db.select().from(requestHistory).where(eq(requestHistory.id, hist.id));
      expect(preHist.length).toBe(1);
      const preApiKey = await connection.db.select().from(apiKeys).where(eq(apiKeys.id, apiKey.id));
      expect(preApiKey.length).toBe(1);
      const preCors = await connection.db.select().from(endpointCors).where(eq(endpointCors.id, cors.id));
      expect(preCors.length).toBe(1);
      const preCondition = await connection.db.select().from(scenarioConditions).where(eq(scenarioConditions.id, condition.id));
      expect(preCondition.length).toBe(1);

      // Perform DELETE /api/projects/:projectId as owner
      const deleteRes = await request(app)
        .delete(`/api/projects/${projectCascade.id}`)
        .set("Cookie", userACookie);

      expect(deleteRes.status).toBe(204);
      expect(deleteRes.body).toEqual({});
      expect(deleteRes.text).toBe("");

      // Verify Project row is removed
      const postProjects = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectCascade.id));
      expect(postProjects.length).toBe(0);

      // Verify cascading deletion of direct child: endpoint
      const postEp = await connection.db.select().from(endpoints).where(eq(endpoints.id, ep.id));
      expect(postEp.length).toBe(0);

      // Verify cascading deletion of transitive child: route
      const postRt = await connection.db.select().from(routes).where(eq(routes.id, rt.id));
      expect(postRt.length).toBe(0);

      // Verify cascading deletion of transitive grandchild: scenario
      const postSc = await connection.db.select().from(scenarios).where(eq(scenarios.id, sc.id));
      expect(postSc.length).toBe(0);

      // Verify cascading deletion of direct child: usage_records
      const postUsage = await connection.db.select().from(usageRecords).where(eq(usageRecords.id, usage.id));
      expect(postUsage.length).toBe(0);

      // Verify cascading deletion of direct child: request_history
      const postHist = await connection.db.select().from(requestHistory).where(eq(requestHistory.id, hist.id));
      expect(postHist.length).toBe(0);

      // Verify cascading deletion of child of endpoint: api_keys
      const postApiKey = await connection.db.select().from(apiKeys).where(eq(apiKeys.id, apiKey.id));
      expect(postApiKey.length).toBe(0);

      // Verify cascading deletion of child of endpoint: endpoint_cors
      const postCors = await connection.db.select().from(endpointCors).where(eq(endpointCors.id, cors.id));
      expect(postCors.length).toBe(0);

      // Verify cascading deletion of child of scenario: scenario_conditions
      const postCondition = await connection.db.select().from(scenarioConditions).where(eq(scenarioConditions.id, condition.id));
      expect(postCondition.length).toBe(0);
    });
  });

  describe("GET /api/projects/:projectId/usage", () => {
    let userAId: string;
    let userACookie = "";
    const userAEmail = `project-usage-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let userBId: string;
    let userBCookie = "";
    const userBEmail = `project-usage-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;

    let projectA: { id: string; name: string; ownerId: string };
    let projectB: { id: string; name: string; ownerId: string };

    beforeAll(async () => {
      // Register User A
      const signUpResA = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userAEmail,
          password: "Password123!",
          name: "User Usage Alpha",
        });
      expect(signUpResA.status).toBe(200);
      userACookie = extractCookies(signUpResA);
      userAId = signUpResA.body.user.id;

      // Register User B
      const signUpResB = await request(app)
        .post("/api/auth/sign-up/email")
        .send({
          email: userBEmail,
          password: "Password123!",
          name: "User Usage Beta",
        });
      expect(signUpResB.status).toBe(200);
      userBCookie = extractCookies(signUpResB);
      userBId = signUpResB.body.user.id;

      // Create Project for User A
      const createResA = await request(app)
        .post("/api/projects")
        .set("Cookie", userACookie)
        .send({ name: "Alpha Usage Project" });
      expect(createResA.status).toBe(201);
      projectA = createResA.body.project;

      // Create Project for User B
      const createResB = await request(app)
        .post("/api/projects")
        .set("Cookie", userBCookie)
        .send({ name: "Beta Usage Project" });
      expect(createResB.status).toBe(201);
      projectB = createResB.body.project;
    });

    afterAll(async () => {
      if (connection) {
        if (userAId) {
          await connection.db.delete(user).where(eq(user.id, userAId));
        }
        if (userBId) {
          await connection.db.delete(user).where(eq(user.id, userBId));
        }
      }
    });

    it("1. rejects unauthenticated requests with HTTP 401", async () => {
      const res = await request(app).get(`/api/projects/${projectA.id}/usage`);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("2. rejects requests with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", "better-auth.session_token=invalid-token-12345");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("3. rejects invalid UUID with HTTP 400", async () => {
      const res = await request(app)
        .get("/api/projects/not-a-valid-uuid/usage")
        .set("Cookie", userACookie);

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        error: "Bad Request",
      });
    });

    it("4. returns HTTP 404 for a non-existent project UUID", async () => {
      const nonExistentId = "00000000-0000-4000-8000-000000000000";
      const res = await request(app)
        .get(`/api/projects/${nonExistentId}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("5. returns HTTP 404 when attempting to access another user's project", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectB.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({
        error: "Not Found",
        message: "Project not found",
      });
    });

    it("6. returns HTTP 200 with default quota and zero usage when no usage record exists", async () => {
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projectId: projectA.id,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        requestCount: 0,
        quotaLimit: DEFAULT_QUOTA_LIMIT,
        remainingRequests: DEFAULT_QUOTA_LIMIT,
        percentUsed: 0,
      });

      // Verify read-only guarantee: no row created in usage_records
      const records = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectA.id));
      expect(records).toHaveLength(0);
    });

    it("7. returns HTTP 200 with accurate usage metrics when usage record exists", async () => {
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      // Insert an active usage record for project A
      const [record] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: projectA.id,
          periodStart,
          periodEnd,
          requestCount: 150,
          quotaLimit: 10_000,
        })
        .returning();

      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projectId: projectA.id,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        requestCount: 150,
        quotaLimit: 10_000,
        remainingRequests: 9850,
        percentUsed: 1.5,
      });

      // Verify read-only guarantee: requestCount did not change
      const [recheck] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.id, record.id));
      expect(recheck.requestCount).toBe(150);

      // Clean up the record
      await connection.db.delete(usageRecords).where(eq(usageRecords.id, record.id));
    });

    it("8. returns HTTP 200 with remainingRequests: 0 and percentUsed: 100 when quota is exhausted", async () => {
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      const [record] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: projectA.id,
          periodStart,
          periodEnd,
          requestCount: 10_000,
          quotaLimit: 10_000,
        })
        .returning();

      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projectId: projectA.id,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        requestCount: 10_000,
        quotaLimit: 10_000,
        remainingRequests: 0,
        percentUsed: 100,
      });

      await connection.db.delete(usageRecords).where(eq(usageRecords.id, record.id));
    });

    it("9. returns HTTP 200 with stored custom quotaLimit", async () => {
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      const [record] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: projectA.id,
          periodStart,
          periodEnd,
          requestCount: 500,
          quotaLimit: 25_000,
        })
        .returning();

      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projectId: projectA.id,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        requestCount: 500,
        quotaLimit: 25_000,
        remainingRequests: 24_500,
        percentUsed: 2,
      });

      await connection.db.delete(usageRecords).where(eq(usageRecords.id, record.id));
    });

    it("10. returns uncapped percentUsed when quota was reduced below current usage", async () => {
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();

      const [record] = await connection.db
        .insert(usageRecords)
        .values({
          projectId: projectA.id,
          periodStart,
          periodEnd,
          requestCount: 150,
          quotaLimit: 100,
        })
        .returning();

      const res = await request(app)
        .get(`/api/projects/${projectA.id}/usage`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        projectId: projectA.id,
        periodStart: periodStart.toISOString(),
        periodEnd: periodEnd.toISOString(),
        requestCount: 150,
        quotaLimit: 100,
        remainingRequests: 0,
        percentUsed: 150,
      });

      await connection.db.delete(usageRecords).where(eq(usageRecords.id, record.id));
    });
  });
});
