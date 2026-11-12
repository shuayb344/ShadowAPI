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
import { projects, user } from "../db/schema.js";

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase("Project Creation Integration (POST /api/projects)", () => {
  let connection: DatabaseConnection;
  let app: ReturnType<typeof createApp>;
  let testUserId: string;
  const testEmail = `project-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const testPassword = "Password123!";
  const testName = "Project Integration User";
  let sessionCookie = "";

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-projects-integration-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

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
    try {
      if (connection && testUserId) {
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
    } finally {
      if (connection) {
        await connection.close();
      }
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
    expect(res.body).toMatchObject({
      name: "My First Project",
      ownerId: testUserId,
    });
    expect(res.body.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(res.body.createdAt).toBeDefined();
    expect(res.body.updatedAt).toBeDefined();
  });

  it("4. persists the created project in PostgreSQL and 5. verifies authenticated user is ownerId", async () => {
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", sessionCookie)
      .send({ name: "Persisted Project" });

    expect(res.status).toBe(201);
    const createdId = res.body.id;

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
    expect(exact100Res.body.name).toBe("B".repeat(100));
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
    expect(res.body.name).toBe("Trimmed Name Test");

    // Verify stored name in PostgreSQL is also trimmed
    const [dbProject] = await connection.db
      .select()
      .from(projects)
      .where(eq(projects.id, res.body.id));
    expect(dbProject.name).toBe("Trimmed Name Test");
  });

  it("9. cleans up the created project when the test user is deleted through CASCADE", async () => {
    // Create a new project for this user
    const res = await request(app)
      .post("/api/projects")
      .set("Cookie", sessionCookie)
      .send({ name: "Cascade Cleanup Project" });

    expect(res.status).toBe(201);
    const projectId = res.body.id;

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
