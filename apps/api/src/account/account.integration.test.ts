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
  account,
  apiKeys,
  endpointCors,
  endpoints,
  projects,
  requestHistory,
  routes,
  scenarioConditions,
  scenarios,
  session,
  usageRecords,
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

interface UserHierarchy {
  userId: string;
  email: string;
  cookie: string;
  accountId: string;
  sessionId: string;
  projectId: string;
  endpointId: string;
  routeId: string;
  scenarioId: string;
  conditionId: string;
  apiKeyId: string;
  corsId: string;
  usageRecordId: string;
  historyId: string;
}

describeWithDatabase("Account Deletion Integration Tests (DELETE /api/account)", () => {
  let connection: DatabaseConnection;
  let app: ReturnType<typeof createApp>;
  const createdUserIds: string[] = [];

  beforeAll(() => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-account-deletion-integration-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });
  });

  afterAll(async () => {
    if (connection) {
      for (const uid of createdUserIds) {
        try {
          await connection.db.delete(user).where(eq(user.id, uid));
        } catch {
          // Ignore cleanup errors for already deleted users
        }
      }
      await connection.close();
    }
  });

  async function seedUserWithFullHierarchy(prefix: string): Promise<UserHierarchy> {
    const email = `account-test-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    const password = "Password123!";
    const name = `Account Test User ${prefix}`;

    // 1. Register user via Better Auth (populates auth.user, auth.account, auth.session)
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .send({ email, password, name });

    expect(signUpRes.status).toBe(200);
    const cookie = extractCookies(signUpRes);
    const userId = signUpRes.body.user.id as string;
    expect(userId).toBeDefined();
    createdUserIds.push(userId);

    // 2. Fetch auth.account record ID
    const [persistedAccount] = await connection.db
      .select({ id: account.id })
      .from(account)
      .where(eq(account.userId, userId));
    expect(persistedAccount).toBeDefined();
    const accountId = persistedAccount.id;

    // 3. Fetch auth.session record ID
    const [persistedSession] = await connection.db
      .select({ id: session.id })
      .from(session)
      .where(eq(session.userId, userId));
    expect(persistedSession).toBeDefined();
    const sessionId = persistedSession.id;

    // 4. Create project
    const projectId = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectId,
      name: `Project ${prefix}`,
      ownerId: userId,
    });

    // 5. Create endpoint
    const endpointId = crypto.randomUUID();
    const publicId = `ep_${prefix}_${crypto.randomBytes(12).toString("base64url")}`;
    await connection.db.insert(endpoints).values({
      id: endpointId,
      projectId,
      name: `Endpoint ${prefix}`,
      publicId,
      isEnabled: true,
    });

    // 6. Create route
    const routeId = crypto.randomUUID();
    await connection.db.insert(routes).values({
      id: routeId,
      endpointId,
      method: "GET",
      path: `/api/v1/test-${prefix}`,
      isEnabled: true,
    });

    // 7. Create scenario
    const scenarioId = crypto.randomUUID();
    await connection.db.insert(scenarios).values({
      id: scenarioId,
      routeId,
      name: `Scenario ${prefix}`,
      isDefault: false,
      priority: 1,
      statusCode: 200,
      responseBody: JSON.stringify({ ok: true }),
      delayMs: 0,
    });

    // 8. Create scenario condition
    const conditionId = crypto.randomUUID();
    await connection.db.insert(scenarioConditions).values({
      id: conditionId,
      scenarioId,
      source: "query",
      property: "status",
      operator: "equals",
      value: "active",
    });

    // 9. Create API key
    const apiKeyId = crypto.randomUUID();
    const keyHash = crypto.randomBytes(32).toString("hex");
    await connection.db.insert(apiKeys).values({
      id: apiKeyId,
      endpointId,
      name: `API Key ${prefix}`,
      keyHash,
      keyPrefix: "sk_live_1234",
    });

    // 10. Create endpoint CORS rule
    const corsId = crypto.randomUUID();
    await connection.db.insert(endpointCors).values({
      id: corsId,
      endpointId,
      origin: "https://example.com",
      allowCredentials: false,
    });

    // 11. Create usage record
    const usageRecordId = crypto.randomUUID();
    await connection.db.insert(usageRecords).values({
      id: usageRecordId,
      projectId,
      periodStart: new Date("2026-01-01T00:00:00Z"),
      periodEnd: new Date("2026-02-01T00:00:00Z"),
      requestCount: 42,
      quotaLimit: 10000,
    });

    // 12. Create request history log
    const historyId = crypto.randomUUID();
    await connection.db.insert(requestHistory).values({
      id: historyId,
      projectId,
      endpointId,
      routeId,
      scenarioId,
      scenarioName: `Scenario ${prefix}`,
      httpMethod: "GET",
      path: `/api/v1/test-${prefix}`,
      statusCode: 200,
      durationMs: 25,
      delayMs: 0,
      matched: true,
    });

    return {
      userId,
      email,
      cookie,
      accountId,
      sessionId,
      projectId,
      endpointId,
      routeId,
      scenarioId,
      conditionId,
      apiKeyId,
      corsId,
      usageRecordId,
      historyId,
    };
  }

  async function verifyHierarchyExistence(
    h: UserHierarchy,
    shouldExist: boolean,
    options?: { checkSession?: boolean },
  ): Promise<void> {
    const expectedLength = shouldExist ? 1 : 0;

    const users = await connection.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, h.userId));
    expect(users).toHaveLength(expectedLength);

    const accounts = await connection.db
      .select({ id: account.id })
      .from(account)
      .where(eq(account.id, h.accountId));
    expect(accounts).toHaveLength(expectedLength);

    if (options?.checkSession !== false) {
      const sessions = await connection.db
        .select({ id: session.id })
        .from(session)
        .where(eq(session.id, h.sessionId));
      expect(sessions).toHaveLength(expectedLength);
    }

    const projs = await connection.db
      .select({ id: projects.id })
      .from(projects)
      .where(eq(projects.id, h.projectId));
    expect(projs).toHaveLength(expectedLength);

    const eps = await connection.db
      .select({ id: endpoints.id })
      .from(endpoints)
      .where(eq(endpoints.id, h.endpointId));
    expect(eps).toHaveLength(expectedLength);

    const rts = await connection.db
      .select({ id: routes.id })
      .from(routes)
      .where(eq(routes.id, h.routeId));
    expect(rts).toHaveLength(expectedLength);

    const scens = await connection.db
      .select({ id: scenarios.id })
      .from(scenarios)
      .where(eq(scenarios.id, h.scenarioId));
    expect(scens).toHaveLength(expectedLength);

    const conds = await connection.db
      .select({ id: scenarioConditions.id })
      .from(scenarioConditions)
      .where(eq(scenarioConditions.id, h.conditionId));
    expect(conds).toHaveLength(expectedLength);

    const keys = await connection.db
      .select({ id: apiKeys.id })
      .from(apiKeys)
      .where(eq(apiKeys.id, h.apiKeyId));
    expect(keys).toHaveLength(expectedLength);

    const corsRules = await connection.db
      .select({ id: endpointCors.id })
      .from(endpointCors)
      .where(eq(endpointCors.id, h.corsId));
    expect(corsRules).toHaveLength(expectedLength);

    const usages = await connection.db
      .select({ id: usageRecords.id })
      .from(usageRecords)
      .where(eq(usageRecords.id, h.usageRecordId));
    expect(usages).toHaveLength(expectedLength);

    const histories = await connection.db
      .select({ id: requestHistory.id })
      .from(requestHistory)
      .where(eq(requestHistory.id, h.historyId));
    expect(histories).toHaveLength(expectedLength);
  }

  describe("Suite 1: Authentication and Session Rejection (401)", () => {
    it("1.1 rejects unauthenticated account deletion with HTTP 401", async () => {
      const res = await request(app).delete("/api/account");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("1.2 rejects deletion request with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .delete("/api/account")
        .set("Cookie", "better-auth.session_token=non-existent-invalid-token");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });

    it("1.3 rejects deletion request with expired session timestamp with HTTP 401", async () => {
      const userH = await seedUserWithFullHierarchy("expired");

      // Set the session expiration timestamp to 1 hour in the past
      await connection.db
        .update(session)
        .set({ expiresAt: new Date(Date.now() - 3600000) })
        .where(eq(session.id, userH.sessionId));

      const res = await request(app)
        .delete("/api/account")
        .set("Cookie", userH.cookie);

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });

      // Confirm user data was NOT deleted (Better Auth cleans up expired session record upon lookup)
      await verifyHierarchyExistence(userH, true, { checkSession: false });
    });
  });

  describe("Suite 2: Complete Account Deletion and Cascade Verification (204 + empty response)", () => {
    it("2.1 deletes account and cascades across all 11 dependent tables returning HTTP 204 with empty body", async () => {
      const userH = await seedUserWithFullHierarchy("full-cascade");

      // Verify all 11 tables contain seeded records
      await verifyHierarchyExistence(userH, true);

      // Execute account deletion
      const res = await request(app)
        .delete("/api/account")
        .set("Cookie", userH.cookie);

      expect(res.status).toBe(204);
      expect(res.text).toBe("");
      expect(res.body).toEqual({});

      // Verify all 11 tables no longer contain the seeded records
      await verifyHierarchyExistence(userH, false);
    });
  });

  describe("Suite 3: Multi-User Data Isolation", () => {
    it("3.1 deletes User A while leaving User B and all associated resources completely intact", async () => {
      const userA = await seedUserWithFullHierarchy("user-a");
      const userB = await seedUserWithFullHierarchy("user-b");

      // Confirm both hierarchies exist before deletion
      await verifyHierarchyExistence(userA, true);
      await verifyHierarchyExistence(userB, true);

      // Delete User A
      const resA = await request(app)
        .delete("/api/account")
        .set("Cookie", userA.cookie);

      expect(resA.status).toBe(204);
      expect(resA.text).toBe("");

      // User A must be completely removed across all 11 tables
      await verifyHierarchyExistence(userA, false);

      // User B must remain completely intact across all 11 tables
      await verifyHierarchyExistence(userB, true);

      // User B can still successfully make authenticated requests
      const projectsRes = await request(app)
        .get("/api/projects")
        .set("Cookie", userB.cookie);

      expect(projectsRes.status).toBe(200);
      expect(Array.isArray(projectsRes.body.projects)).toBe(true);
      const userBProjects = projectsRes.body.projects as Array<{ id: string }>;
      expect(userBProjects.some((p) => p.id === userB.projectId)).toBe(true);
    });
  });

  describe("Suite 4: Immediate Session Invalidation After Account Deletion", () => {
    it("4.1 rejects reuse of previously valid session cookie after deletion with HTTP 401", async () => {
      const userH = await seedUserWithFullHierarchy("session-inval");

      // Delete account
      const deleteRes = await request(app)
        .delete("/api/account")
        .set("Cookie", userH.cookie);
      expect(deleteRes.status).toBe(204);

      // Reusing the session for DELETE /api/account must immediately fail
      const repeatDeleteRes = await request(app)
        .delete("/api/account")
        .set("Cookie", userH.cookie);

      expect(repeatDeleteRes.status).toBe(401);
      expect(repeatDeleteRes.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });

      // Reusing the session for any other protected endpoint must also immediately fail
      const protectedRes = await request(app)
        .get("/api/projects")
        .set("Cookie", userH.cookie);

      expect(protectedRes.status).toBe(401);
      expect(protectedRes.body).toEqual({
        error: "Unauthorized",
        message: "Authentication required",
      });
    });
  });

  describe("Suite 5: Client-Supplied Parameter Immunity", () => {
    it("5.1 ignores client-supplied userId in request body and only deletes the authenticated caller", async () => {
      const userCaller = await seedUserWithFullHierarchy("caller-body");
      const userTarget = await seedUserWithFullHierarchy("target-body");

      await verifyHierarchyExistence(userCaller, true);
      await verifyHierarchyExistence(userTarget, true);

      // Malicious caller tries to delete userTarget via request body
      const res = await request(app)
        .delete("/api/account")
        .set("Cookie", userCaller.cookie)
        .send({
          userId: userTarget.userId,
          id: userTarget.userId,
          targetUserId: userTarget.userId,
        });

      expect(res.status).toBe(204);

      // Caller is deleted
      await verifyHierarchyExistence(userCaller, false);

      // Target remains completely intact
      await verifyHierarchyExistence(userTarget, true);
    });

    it("5.2 ignores client-supplied userId in query parameters and only deletes the authenticated caller", async () => {
      const userCaller = await seedUserWithFullHierarchy("caller-query");
      const userTarget = await seedUserWithFullHierarchy("target-query");

      await verifyHierarchyExistence(userCaller, true);
      await verifyHierarchyExistence(userTarget, true);

      // Malicious caller tries to delete userTarget via query parameters
      const res = await request(app)
        .delete(`/api/account?userId=${userTarget.userId}&id=${userTarget.userId}`)
        .set("Cookie", userCaller.cookie);

      expect(res.status).toBe(204);

      // Caller is deleted
      await verifyHierarchyExistence(userCaller, false);

      // Target remains completely intact
      await verifyHierarchyExistence(userTarget, true);
    });
  });
});
