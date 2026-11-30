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
  endpoints,
  projects,
  user,
} from "../db/schema.js";
import { hashApiKey } from "./api-keys.utils.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

describeWithDatabase("Per-Endpoint API Key Management API Integration Tests", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  // User A (primary test user)
  let userAId: string;
  let userACookie: string;
  let projectAId: string;
  let endpointAId: string;
  let endpointA2Id: string; // second endpoint under User A's project A

  // User A Project 2 (for project mismatch testing)
  let projectA2Id: string;
  let endpointAProj2Id: string;

  // User B (cross-tenant user)
  let userBId: string;
  let userBCookie: string;
  let projectBId: string;
  let endpointBId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-api-keys-integration-tests",
      google: null,
    });

    app = createApp({ auth, db: connection.db });

    // Register User A
    const userAEmail = `apikey-test-a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    const signUpA = await request(app)
      .post("/api/auth/sign-up/email")
      .send({
        email: userAEmail,
        password: "Password123!",
        name: "User APIKey A",
      });
    expect(signUpA.status).toBe(200);
    userACookie = extractCookies(signUpA);
    userAId = signUpA.body.user.id;

    // Register User B
    const userBEmail = `apikey-test-b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
    const signUpB = await request(app)
      .post("/api/auth/sign-up/email")
      .send({
        email: userBEmail,
        password: "Password123!",
        name: "User APIKey B",
      });
    expect(signUpB.status).toBe(200);
    userBCookie = extractCookies(signUpB);
    userBId = signUpB.body.user.id;

    // Create User A Project 1
    const projARes = await request(app)
      .post("/api/projects")
      .set("Cookie", userACookie)
      .send({ name: "User A API Key Project 1" });
    expect(projARes.status).toBe(201);
    projectAId = projARes.body.project.id;

    // Create User A Project 2
    const projA2Res = await request(app)
      .post("/api/projects")
      .set("Cookie", userACookie)
      .send({ name: "User A API Key Project 2" });
    expect(projA2Res.status).toBe(201);
    projectA2Id = projA2Res.body.project.id;

    // Create User B Project 1
    const projBRes = await request(app)
      .post("/api/projects")
      .set("Cookie", userBCookie)
      .send({ name: "User B API Key Project 1" });
    expect(projBRes.status).toBe(201);
    projectBId = projBRes.body.project.id;

    // Create Endpoint 1 under Project A
    const epARes = await request(app)
      .post(`/api/projects/${projectAId}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "User A Endpoint 1" });
    expect(epARes.status).toBe(201);
    endpointAId = epARes.body.endpoint.id;

    // Create Endpoint 2 under Project A
    const epA2Res = await request(app)
      .post(`/api/projects/${projectAId}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "User A Endpoint 2" });
    expect(epA2Res.status).toBe(201);
    endpointA2Id = epA2Res.body.endpoint.id;

    // Create Endpoint under Project A2
    const epAProj2Res = await request(app)
      .post(`/api/projects/${projectA2Id}/endpoints`)
      .set("Cookie", userACookie)
      .send({ name: "User A Project 2 Endpoint" });
    expect(epAProj2Res.status).toBe(201);
    endpointAProj2Id = epAProj2Res.body.endpoint.id;

    // Create Endpoint under Project B
    const epBRes = await request(app)
      .post(`/api/projects/${projectBId}/endpoints`)
      .set("Cookie", userBCookie)
      .send({ name: "User B Endpoint 1" });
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

  describe("POST /api/projects/:projectId/endpoints/:endpointId/api-keys", () => {
    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .send({ name: "Unauthorized Key" });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("Unauthorized");
    });

    it("2. rejects request with invalid session cookie with HTTP 401", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", "better-auth.session_token=invalid_or_expired_token")
        .send({ name: "Invalid Session Key" });

      expect(res.status).toBe(401);
      expect(res.body.error).toBe("Unauthorized");
    });

    it("3. rejects malformed projectId or endpointId with HTTP 400", async () => {
      const badProjectRes = await request(app)
        .post(`/api/projects/not-a-uuid/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Bad Project UUID" });
      expect(badProjectRes.status).toBe(400);

      const badEndpointRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/not-a-uuid/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Bad Endpoint UUID" });
      expect(badEndpointRes.status).toBe(400);
    });

    it("4. rejects validation failures (empty name, whitespace, long name, past date, extra fields) with HTTP 400", async () => {
      // Empty name
      const emptyRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "" });
      expect(emptyRes.status).toBe(400);
      expect(emptyRes.body.error).toBe("Bad Request");

      // Whitespace name
      const wsRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "   " });
      expect(wsRes.status).toBe(400);

      // Exceeds 100 characters
      const longRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "a".repeat(101) });
      expect(longRes.status).toBe(400);

      // Past expiresAt
      const pastRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({
          name: "Past Expiry Key",
          expiresAt: "2020-01-01T00:00:00.000Z",
        });
      expect(pastRes.status).toBe(400);

      // Malformed expiresAt
      const malformedDateRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({
          name: "Malformed Date Key",
          expiresAt: "not-a-date",
        });
      expect(malformedDateRes.status).toBe(400);

      // Extra fields rejected by strict object
      const extraRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({
          name: "Injected Key",
          key: "sh_live_injected",
          keyHash: "injected",
        });
      expect(extraRes.status).toBe(400);
    });

    it("5. enforces tenant isolation: returns 404 for nonexistent or foreign resources", async () => {
      const nonExistentUuid = "00000000-0000-4000-8000-000000000000";

      // Nonexistent project
      const nonProjRes = await request(app)
        .post(`/api/projects/${nonExistentUuid}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Nonexistent Project" });
      expect(nonProjRes.status).toBe(404);
      expect(nonProjRes.body.message).toBe("Resource not found");

      // Nonexistent endpoint
      const nonEpRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${nonExistentUuid}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Nonexistent Endpoint" });
      expect(nonEpRes.status).toBe(404);
      expect(nonEpRes.body.message).toBe("Resource not found");

      // User B attempting to create key on User A's endpoint
      const crossUserRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userBCookie)
        .send({ name: "Cross User Key" });
      expect(crossUserRes.status).toBe(404);
      expect(crossUserRes.body.message).toBe("Resource not found");

      // User A endpoint under wrong User A project (project mismatch)
      const mismatchRes = await request(app)
        .post(`/api/projects/${projectA2Id}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Mismatched Project Key" });
      expect(mismatchRes.status).toBe(404);
      expect(mismatchRes.body.message).toBe("Resource not found");
    });

    it("6. successfully creates permanent API key and reveals raw key once with keyHash verification", async () => {
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "  Production Ingestion Key  " });

      expect(res.status).toBe(201);
      expect(res.body.apiKey).toBeDefined();

      const created = res.body.apiKey;
      expect(created.id).toBeDefined();
      expect(created.endpointId).toBe(endpointAId);
      expect(created.name).toBe("Production Ingestion Key"); // trimmed
      expect(created.expiresAt).toBeNull();
      expect(created.revokedAt).toBeNull();
      expect(created.createdAt).toBeDefined();

      // One-time raw key disclosure
      expect(created.key).toBeDefined();
      expect(created.key.startsWith("sh_live_")).toBe(true);
      expect(created.key).toHaveLength(51);

      // Display prefix
      expect(created.keyPrefix).toBe(created.key.slice(0, 16) + "...");

      // keyHash must NOT be in the response body
      expect(created.keyHash).toBeUndefined();

      // Verify database state: row exists, key_hash matches SHA-256(rawKey), raw key is NOT in DB
      const [dbRow] = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, created.id));

      expect(dbRow).toBeDefined();
      expect(dbRow.endpointId).toBe(endpointAId);
      expect(dbRow.name).toBe("Production Ingestion Key");
      expect(dbRow.keyPrefix).toBe(created.keyPrefix);
      expect(dbRow.keyHash).toBe(hashApiKey(created.key));
      expect(dbRow.expiresAt).toBeNull();
      expect(dbRow.revokedAt).toBeNull();
      // Raw key must never be persisted
      expect(JSON.stringify(dbRow)).not.toContain(created.key);
    });

    it("7. successfully creates expiring API key with future timestamp", async () => {
      const futureDate = "2099-01-01T00:00:00.000Z";
      const res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({
          name: "Expiring Test Key",
          expiresAt: futureDate,
        });

      expect(res.status).toBe(201);
      const created = res.body.apiKey;
      expect(created.name).toBe("Expiring Test Key");
      expect(new Date(created.expiresAt).toISOString()).toBe(futureDate);
      expect(created.revokedAt).toBeNull();
      expect(created.key.startsWith("sh_live_")).toBe(true);
      expect(created.keyHash).toBeUndefined();

      // Verify in DB
      const [dbRow] = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, created.id));

      expect(dbRow).toBeDefined();
      expect(dbRow.expiresAt).toBeInstanceOf(Date);
      expect(dbRow.expiresAt?.toISOString()).toBe(futureDate);
    });
  });

  describe("GET /api/projects/:projectId/endpoints/:endpointId/api-keys", () => {
    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app).get(
        `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`,
      );
      expect(res.status).toBe(401);
    });

    it("2. rejects malformed UUID with HTTP 400", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectAId}/endpoints/invalid-uuid/api-keys`)
        .set("Cookie", userACookie);
      expect(res.status).toBe(400);
    });

    it("3. enforces tenant isolation: returns 404 for nonexistent, cross-tenant, or mismatched resources", async () => {
      const nonExistentUuid = "00000000-0000-4000-8000-000000000000";

      // Nonexistent project
      const nonProjRes = await request(app)
        .get(`/api/projects/${nonExistentUuid}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie);
      expect(nonProjRes.status).toBe(404);

      // User B accessing User A's keys
      const crossUserRes = await request(app)
        .get(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userBCookie);
      expect(crossUserRes.status).toBe(404);

      // Mismatched project and endpoint
      const mismatchRes = await request(app)
        .get(`/api/projects/${projectA2Id}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie);
      expect(mismatchRes.status).toBe(404);
    });

    it("4. returns empty array for endpoint with no API keys", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectAId}/endpoints/${endpointA2Id}/api-keys`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.apiKeys).toEqual([]);
    });

    it("5. lists keys sorted createdAt DESC, id DESC and strictly excludes raw key and keyHash", async () => {
      const res = await request(app)
        .get(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie);

      expect(res.status).toBe(200);
      expect(res.body.apiKeys).toBeInstanceOf(Array);
      expect(res.body.apiKeys.length).toBeGreaterThanOrEqual(2);

      for (const item of res.body.apiKeys) {
        expect(item.id).toBeDefined();
        expect(item.endpointId).toBe(endpointAId);
        expect(item.name).toBeDefined();
        expect(item.keyPrefix).toBeDefined();
        expect(item.keyPrefix.startsWith("sh_live_")).toBe(true);
        expect(item.keyPrefix.endsWith("...")).toBe(true);
        expect(item.createdAt).toBeDefined();

        // Strict omission of secrets
        expect(item.key).toBeUndefined();
        expect(item.keyHash).toBeUndefined();
      }

      // Verify descending ordering
      for (let i = 0; i < res.body.apiKeys.length - 1; i++) {
        const current = res.body.apiKeys[i];
        const next = res.body.apiKeys[i + 1];
        const currentTime = new Date(current.createdAt).getTime();
        const nextTime = new Date(next.createdAt).getTime();
        expect(currentTime).toBeGreaterThanOrEqual(nextTime);
        if (currentTime === nextTime) {
          expect(current.id.localeCompare(next.id)).toBeGreaterThanOrEqual(0);
        }
      }
    });
  });

  describe("POST /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId/revoke", () => {
    let keyToRevokeId: string;
    let foreignKeyId: string;

    beforeAll(async () => {
      // Create key to revoke on Endpoint A
      const createRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Key to Revoke" });
      expect(createRes.status).toBe(201);
      keyToRevokeId = createRes.body.apiKey.id;

      // Create key on Endpoint B (User B)
      const foreignCreateRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/api-keys`)
        .set("Cookie", userBCookie)
        .send({ name: "User B Key" });
      expect(foreignCreateRes.status).toBe(201);
      foreignKeyId = foreignCreateRes.body.apiKey.id;
    });

    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app).post(
        `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToRevokeId}/revoke`,
      );
      expect(res.status).toBe(401);
    });

    it("2. rejects malformed UUID with HTTP 400", async () => {
      const res = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/not-a-uuid/revoke`,
        )
        .set("Cookie", userACookie);
      expect(res.status).toBe(400);
    });

    it("3. enforces tenant isolation: returns 404 for foreign or cross-endpoint revocation", async () => {
      // User B attempting to revoke User A's key
      const crossUserRes = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToRevokeId}/revoke`,
        )
        .set("Cookie", userBCookie);
      expect(crossUserRes.status).toBe(404);

      // User A attempting to revoke User B's key
      const userARevokingB = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${foreignKeyId}/revoke`,
        )
        .set("Cookie", userACookie);
      expect(userARevokingB.status).toBe(404);

      // User A attempting to revoke key through wrong endpoint URL (endpointA2Id)
      const wrongEndpointRes = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointA2Id}/api-keys/${keyToRevokeId}/revoke`,
        )
        .set("Cookie", userACookie);
      expect(wrongEndpointRes.status).toBe(404);

      // Nonexistent key
      const nonExistentUuid = "00000000-0000-4000-8000-000000000000";
      const nonExistentRes = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${nonExistentUuid}/revoke`,
        )
        .set("Cookie", userACookie);
      expect(nonExistentRes.status).toBe(404);
    });

    it("4. successfully revokes key and repeated calls are strictly idempotent", async () => {
      // First revoke
      const res1 = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToRevokeId}/revoke`,
        )
        .set("Cookie", userACookie);

      expect(res1.status).toBe(200);
      expect(res1.body.apiKey).toBeDefined();
      expect(res1.body.apiKey.id).toBe(keyToRevokeId);
      expect(res1.body.apiKey.revokedAt).not.toBeNull();
      expect(res1.body.apiKey.key).toBeUndefined();
      expect(res1.body.apiKey.keyHash).toBeUndefined();

      const firstRevokedAt = res1.body.apiKey.revokedAt;

      // Small delay to ensure timestamp progression if not idempotent
      await new Promise((r) => setTimeout(r, 50));

      // Second revoke (idempotency check)
      const res2 = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToRevokeId}/revoke`,
        )
        .set("Cookie", userACookie);

      expect(res2.status).toBe(200);
      expect(res2.body.apiKey.id).toBe(keyToRevokeId);
      // Revocation timestamp MUST remain identical to the first revocation
      expect(new Date(res2.body.apiKey.revokedAt).getTime()).toBe(
        new Date(firstRevokedAt).getTime(),
      );

      // Check DB directly
      const [dbRow] = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, keyToRevokeId));

      expect(dbRow.revokedAt).toBeInstanceOf(Date);
      expect(dbRow.revokedAt?.toISOString()).toBe(new Date(firstRevokedAt).toISOString());
    });
  });

  describe("DELETE /api/projects/:projectId/endpoints/:endpointId/api-keys/:apiKeyId", () => {
    let keyToDeleteId: string;
    let foreignKeyId: string;

    beforeAll(async () => {
      // Create key to delete on Endpoint A
      const createRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Key to Delete" });
      expect(createRes.status).toBe(201);
      keyToDeleteId = createRes.body.apiKey.id;

      // Create key on Endpoint B (User B)
      const foreignCreateRes = await request(app)
        .post(`/api/projects/${projectBId}/endpoints/${endpointBId}/api-keys`)
        .set("Cookie", userBCookie)
        .send({ name: "User B Delete Test Key" });
      expect(foreignCreateRes.status).toBe(201);
      foreignKeyId = foreignCreateRes.body.apiKey.id;
    });

    it("1. rejects unauthenticated request with HTTP 401", async () => {
      const res = await request(app).delete(
        `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToDeleteId}`,
      );
      expect(res.status).toBe(401);
    });

    it("2. rejects malformed UUID with HTTP 400", async () => {
      const res = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/not-a-uuid`,
        )
        .set("Cookie", userACookie);
      expect(res.status).toBe(400);
    });

    it("3. enforces tenant isolation: returns 404 for foreign or cross-endpoint deletion", async () => {
      // User B attempting to delete User A's key
      const crossUserRes = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToDeleteId}`,
        )
        .set("Cookie", userBCookie);
      expect(crossUserRes.status).toBe(404);

      // User A attempting to delete User B's key
      const userADeletingB = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${foreignKeyId}`,
        )
        .set("Cookie", userACookie);
      expect(userADeletingB.status).toBe(404);

      // User A attempting to delete key through wrong endpoint URL
      const wrongEndpointRes = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointA2Id}/api-keys/${keyToDeleteId}`,
        )
        .set("Cookie", userACookie);
      expect(wrongEndpointRes.status).toBe(404);

      // Nonexistent key
      const nonExistentUuid = "00000000-0000-4000-8000-000000000000";
      const nonExistentRes = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${nonExistentUuid}`,
        )
        .set("Cookie", userACookie);
      expect(nonExistentRes.status).toBe(404);
    });

    it("4. successfully deletes key, returning 204 No Content with empty body", async () => {
      const res = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToDeleteId}`,
        )
        .set("Cookie", userACookie);

      expect(res.status).toBe(204);
      expect(res.text).toBe("");

      // Confirm row was deleted from database
      const [dbRow] = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.id, keyToDeleteId));
      expect(dbRow).toBeUndefined();

      // Subsequent delete returns 404
      const secondDeleteRes = await request(app)
        .delete(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToDeleteId}`,
        )
        .set("Cookie", userACookie);
      expect(secondDeleteRes.status).toBe(404);

      // Subsequent revoke returns 404
      const revokeRes = await request(app)
        .post(
          `/api/projects/${projectAId}/endpoints/${endpointAId}/api-keys/${keyToDeleteId}/revoke`,
        )
        .set("Cookie", userACookie);
      expect(revokeRes.status).toBe(404);
    });
  });

  describe("Endpoint Cascade Deletion", () => {
    it("deleting an endpoint cascades and deletes all associated api_keys", async () => {
      // Create a temporary endpoint dedicated to cascade testing
      const epRes = await request(app)
        .post(`/api/projects/${projectAId}/endpoints`)
        .set("Cookie", userACookie)
        .send({ name: "Cascade Test Endpoint" });
      expect(epRes.status).toBe(201);
      const tempEpId = epRes.body.endpoint.id;

      // Create two keys under this temporary endpoint
      const key1Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${tempEpId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Cascade Key 1" });
      expect(key1Res.status).toBe(201);

      const key2Res = await request(app)
        .post(`/api/projects/${projectAId}/endpoints/${tempEpId}/api-keys`)
        .set("Cookie", userACookie)
        .send({ name: "Cascade Key 2" });
      expect(key2Res.status).toBe(201);

      // Verify keys exist in DB
      const preKeys = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.endpointId, tempEpId));
      expect(preKeys.length).toBe(2);

      // Delete the endpoint
      const delEpRes = await request(app)
        .delete(`/api/projects/${projectAId}/endpoints/${tempEpId}`)
        .set("Cookie", userACookie);
      expect(delEpRes.status).toBe(204);

      // Verify all keys for this endpoint were cascaded and deleted
      const postKeys = await connection.db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.endpointId, tempEpId));
      expect(postKeys.length).toBe(0);
    });
  });
});
