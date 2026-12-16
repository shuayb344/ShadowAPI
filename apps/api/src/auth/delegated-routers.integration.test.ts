import {
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";
import { inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createDatabaseConnection, type DatabaseConnection } from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import { jwks, projects, user } from "../db/schema.js";
import { createAuth, SHADOWAPI_OAUTH_SCOPES } from "./auth.js";
import type { AuthConfig } from "./config.js";
import { verifyDelegatedAccessToken } from "./delegated-jwt.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

describeWithDatabase(
  "B2.3 & B2.4 Delegated Auth, Scope & Router Integration (shadowapi_test)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    const runId = randomUUID();
    const baseUrl = "http://localhost:3000";
    const frontendUrl = "https://app.test.example.com";
    const apiResourceUrl = `https://api-${runId}.example.com`;
    const mcpResourceUrl = `https://mcp-${runId}.example.com`;
    const authConfig: AuthConfig = {
      baseUrl,
      secret: "test-b23-delegated-routers-secret-at-least-32-bytes!",
      google: null,
      oauth: {
        frontendUrl,
        mcpResourceUrl,
        apiResourceUrl,
        cookieDomain: null,
        mcpAccessTokenExpiresIn: 600,
        apiAccessTokenExpiresIn: 60,
      },
    };

    const jwkId = randomUUID();
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const { privateKey: roguePrivateKey } = generateKeyPairSync("ed25519");
    const publicJwk = publicKey.export({ format: "jwk" });

    const createdJwkIds: string[] = [];
    const createdUserIds: string[] = [];
    const createdProjectIds: string[] = [];

    async function signUpUser(prefix: string) {
      const email = `${prefix}-${randomUUID()}@example.com`;
      const res = await request(app)
        .post("/api/auth/sign-up/email")
        .set("Origin", frontendUrl)
        .send({
          name: `B24 ${prefix} User`,
          email,
          password: "Password123!",
        });
      expect(res.status).toBe(200);
      const userId = res.body?.user?.id as string | undefined;
      expect(userId).toBeTypeOf("string");
      createdUserIds.push(userId!);
      const cookieHeader = extractCookies(res);
      expect(cookieHeader).not.toBe("");
      return { userId: userId!, cookieHeader };
    }

    function issueDelegatedToken(params: {
      userId: string;
      scopes: string[];
      issuer?: string;
      audience?: string;
      typ?: string;
      expOffsetSeconds?: number;
      signingKey?: KeyObject;
    }): string {
      const now = Math.floor(Date.now() / 1000);
      const header = {
        alg: "EdDSA",
        typ: params.typ ?? "at+jwt",
        kid: jwkId,
      };
      const payload = {
        iss: params.issuer ?? baseUrl,
        aud: params.audience ?? apiResourceUrl,
        sub: params.userId,
        azp: `mcp-client-${runId}`,
        client_id: `mcp-client-${runId}`,
        scope: params.scopes.join(" "),
        iat: now - 5,
        exp: now + (params.expOffsetSeconds ?? 60),
        jti: randomUUID(),
      };
      const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
      const signature = cryptoSign(
        null,
        Buffer.from(signingInput, "utf8"),
        params.signingKey ?? privateKey,
      ).toString("base64url");
      return `${signingInput}.${signature}`;
    }

    beforeAll(async () => {
      connection = createDatabaseConnection(getTestDatabaseUrl());
      createdJwkIds.push(jwkId);
      await connection.db.insert(jwks).values({
        id: jwkId,
        publicKey: JSON.stringify(publicJwk),
        privateKey: "synthetic-test-only-private-key-placeholder",
        alg: "EdDSA",
        crv: "Ed25519",
      });

      auth = createAuth(connection.db, authConfig);
      app = createApp({
        auth,
        authConfig,
        db: connection.db,
        authRateLimit: { enabled: false },
        readinessProbe: async () => {},
      });
    });

    afterAll(async () => {
      try {
        if (createdProjectIds.length > 0) {
          await connection.db
            .delete(projects)
            .where(inArray(projects.id, createdProjectIds));
        }
        if (createdUserIds.length > 0) {
          await connection.db
            .delete(user)
            .where(inArray(user.id, createdUserIds));
        }
        if (createdJwkIds.length > 0) {
          await connection.db
            .delete(jwks)
            .where(inArray(jwks.id, createdJwkIds));
        }
      } finally {
        await connection?.close();
      }
    });

    it("verifies a real delegated token directly via createAuth, auth.api.getJwks(), and PostgreSQL auth.user", async () => {
      const { userId } = await signUpUser("direct-pg");
      const token = issueDelegatedToken({
        userId,
        scopes: ["projects:read", "endpoints:write"],
      });

      const ctx = await verifyDelegatedAccessToken(token, {
        auth,
        db: connection.db,
        issuer: baseUrl,
        audience: apiResourceUrl,
      });

      expect(ctx.kind).toBe("oauth");
      expect(ctx.user.id).toBe(userId);
      expect(ctx.clientId).toBe(`mcp-client-${runId}`);
      expect(Array.from(ctx.scopes).sort()).toEqual([
        "endpoints:write",
        "projects:read",
      ]);
    });

    it("enforces positive and negative read/write scopes across projects, endpoints, routes, scenarios, and history", async () => {
      const { userId, cookieHeader } = await signUpUser("scopes-matrix");

      const projRead = issueDelegatedToken({ userId, scopes: ["projects:read"] });
      const projWrite = issueDelegatedToken({ userId, scopes: ["projects:write"] });
      const epRead = issueDelegatedToken({ userId, scopes: ["endpoints:read"] });
      const epWrite = issueDelegatedToken({ userId, scopes: ["endpoints:write"] });
      const routeRead = issueDelegatedToken({ userId, scopes: ["routes:read"] });
      const routeWrite = issueDelegatedToken({ userId, scopes: ["routes:write"] });
      const scenRead = issueDelegatedToken({ userId, scopes: ["scenarios:read"] });
      const scenWrite = issueDelegatedToken({ userId, scopes: ["scenarios:write"] });
      const histRead = issueDelegatedToken({ userId, scopes: ["history:read"] });

      // 1. Projects
      expect(
        (
          await request(app)
            .post("/api/projects")
            .set("Authorization", `Bearer ${projRead}`)
            .send({ name: "Denied" })
        ).status,
      ).toBe(403);
      const createProjRes = await request(app)
        .post("/api/projects")
        .set("Authorization", `Bearer ${projWrite}`)
        .send({ name: `Matrix Project ${runId}` });
      expect(createProjRes.status).toBe(201);
      const projectId = createProjRes.body.project.id as string;
      createdProjectIds.push(projectId);

      expect(
        (
          await request(app)
            .get("/api/projects")
            .set("Authorization", `Bearer ${projWrite}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}`)
            .set("Authorization", `Bearer ${projRead}`)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/projects/${projectId}`)
            .set("Authorization", `Bearer ${projRead}`)
            .send({ name: "Denied Patch" })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/projects/${projectId}`)
            .set("Authorization", `Bearer ${projWrite}`)
            .send({ name: `Matrix Project Updated ${runId}` })
        ).status,
      ).toBe(200);

      // 2. Endpoints
      expect(
        (
          await request(app)
            .post(`/api/projects/${projectId}/endpoints`)
            .set("Authorization", `Bearer ${epRead}`)
            .send({ name: "Denied" })
        ).status,
      ).toBe(403);
      const createEpRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints`)
        .set("Authorization", `Bearer ${epWrite}`)
        .send({ name: "Matrix Endpoint" });
      expect(createEpRes.status).toBe(201);
      const endpointId = createEpRes.body.endpoint.id as string;
      const endpointPublicId = createEpRes.body.endpoint.publicId as string;

      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}/endpoints`)
            .set("Authorization", `Bearer ${epWrite}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}/endpoints/${endpointId}`)
            .set("Authorization", `Bearer ${epRead}`)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/projects/${projectId}/endpoints/${endpointId}`)
            .set("Authorization", `Bearer ${epRead}`)
            .send({ name: "Denied" })
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .patch(`/api/projects/${projectId}/endpoints/${endpointId}`)
            .set("Authorization", `Bearer ${epWrite}`)
            .send({ name: "Matrix Endpoint Updated" })
        ).status,
      ).toBe(200);

      // 3. Routes
      expect(
        (
          await request(app)
            .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
            .set("Authorization", `Bearer ${routeRead}`)
            .send({ method: "GET", path: "/items" })
        ).status,
      ).toBe(403);
      const createRouteRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
        .set("Authorization", `Bearer ${routeWrite}`)
        .send({ method: "GET", path: "/items" });
      expect(createRouteRes.status).toBe(201);
      const routeId = createRouteRes.body.route.id as string;

      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
            .set("Authorization", `Bearer ${routeWrite}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}`,
            )
            .set("Authorization", `Bearer ${routeRead}`)
        ).status,
      ).toBe(200);

      // 4. Scenarios
      expect(
        (
          await request(app)
            .post(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios`,
            )
            .set("Authorization", `Bearer ${scenRead}`)
            .send({
              name: "Denied",
              priority: 1,
              statusCode: 200,
              responseBody: JSON.stringify({ ok: true }),
              conditions: [{ source: "query", property: "mode", operator: "exists" }],
            })
        ).status,
      ).toBe(403);
      const createScenarioRes = await request(app)
        .post(
          `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios`,
        )
        .set("Authorization", `Bearer ${scenWrite}`)
        .send({
          name: "Matrix 200",
          priority: 1,
          statusCode: 200,
          responseBody: JSON.stringify({ ok: true }),
          responseHeaders: { "content-type": "application/json" },
          conditions: [{ source: "query", property: "mode", operator: "exists" }],
        });
      expect(createScenarioRes.status).toBe(201);
      const scenarioId = createScenarioRes.body.scenario.id as string;

      expect(
        (
          await request(app)
            .get(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios`,
            )
            .set("Authorization", `Bearer ${scenWrite}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
            )
            .set("Authorization", `Bearer ${scenRead}`)
        ).status,
      ).toBe(200);

      // 5. History
      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}/endpoints/${endpointId}/history`)
            .set("Authorization", `Bearer ${epRead}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}/endpoints/${endpointId}/history`)
            .set("Authorization", `Bearer ${histRead}`)
        ).status,
      ).toBe(200);

      // 6. Browser session and public routes remain intact
      expect(
        (
          await request(app)
            .get(`/api/projects/${projectId}`)
            .set("Cookie", cookieHeader)
        ).status,
      ).toBe(200);
      expect((await request(app).get("/health")).status).toBe(200);
      expect((await request(app).get("/ready")).status).toBe(200);
      expect(
        (await request(app).get("/.well-known/oauth-authorization-server"))
          .status,
      ).toBe(200);
      expect(
        (
          await request(app).get(
            `/mock/${endpointPublicId}/items?mode=integration`,
          )
        ).status,
      ).toBe(200);

      // Cleanup writes via delegated write scopes (verifying DELETE too)
      expect(
        (
          await request(app)
            .delete(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
            )
            .set("Authorization", `Bearer ${scenRead}`)
        ).status,
      ).toBe(403);
      expect(
        (
          await request(app)
            .delete(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
            )
            .set("Authorization", `Bearer ${scenWrite}`)
        ).status,
      ).toBe(204);
      expect(
        (
          await request(app)
            .delete(
              `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}`,
            )
            .set("Authorization", `Bearer ${routeWrite}`)
        ).status,
      ).toBe(204);
      expect(
        (
          await request(app)
            .delete(`/api/projects/${projectId}/endpoints/${endpointId}`)
            .set("Authorization", `Bearer ${epWrite}`)
        ).status,
      ).toBe(204);
      expect(
        (
          await request(app)
            .delete(`/api/projects/${projectId}`)
            .set("Authorization", `Bearer ${projWrite}`)
        ).status,
      ).toBe(204);
    });

    it("enforces requireSessionOnly on all account, api-keys (including revoke/delete), and cors (including delete) routes", async () => {
      const { userId, cookieHeader } = await signUpUser("session-only-full");

      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", cookieHeader)
        .send({ name: `Session Only Project ${runId}` });
      expect(projRes.status).toBe(201);
      const projectId = projRes.body.project.id as string;
      createdProjectIds.push(projectId);

      const epRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints`)
        .set("Cookie", cookieHeader)
        .send({ name: "Session Only Endpoint" });
      expect(epRes.status).toBe(201);
      const endpointId = epRes.body.endpoint.id as string;

      const createKeyRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
        .set("Cookie", cookieHeader)
        .send({ name: "Session Key" });
      expect(createKeyRes.status).toBe(201);
      const apiKeyId = createKeyRes.body.apiKey.id as string;

      const createCorsRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/cors`)
        .set("Cookie", cookieHeader)
        .send({ origin: "https://allowed.example.com" });
      expect(createCorsRes.status).toBe(201);
      const corsId = createCorsRes.body.cors.id as string;

      const allScopesToken = issueDelegatedToken({
        userId,
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
      });

      const sessionOnlyEndpoints = [
        request(app)
          .delete("/api/account")
          .set("Authorization", `Bearer ${allScopesToken}`),
        request(app)
          .get(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
          .set("Authorization", `Bearer ${allScopesToken}`),
        request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/api-keys`)
          .set("Authorization", `Bearer ${allScopesToken}`)
          .send({ name: "OAuth Key" }),
        request(app)
          .post(
            `/api/projects/${projectId}/endpoints/${endpointId}/api-keys/${apiKeyId}/revoke`,
          )
          .set("Authorization", `Bearer ${allScopesToken}`),
        request(app)
          .delete(
            `/api/projects/${projectId}/endpoints/${endpointId}/api-keys/${apiKeyId}`,
          )
          .set("Authorization", `Bearer ${allScopesToken}`),
        request(app)
          .get(`/api/projects/${projectId}/endpoints/${endpointId}/cors`)
          .set("Authorization", `Bearer ${allScopesToken}`),
        request(app)
          .post(`/api/projects/${projectId}/endpoints/${endpointId}/cors`)
          .set("Authorization", `Bearer ${allScopesToken}`)
          .send({ origin: "https://oauth.example.com" }),
        request(app)
          .delete(
            `/api/projects/${projectId}/endpoints/${endpointId}/cors/${corsId}`,
          )
          .set("Authorization", `Bearer ${allScopesToken}`),
      ];

      for (const reqPromise of sessionOnlyEndpoints) {
        const res = await reqPromise;
        expect(res.status).toBe(403);
      }

      // Browser session succeeds on revoke/delete/account delete
      expect(
        (
          await request(app)
            .post(
              `/api/projects/${projectId}/endpoints/${endpointId}/api-keys/${apiKeyId}/revoke`,
            )
            .set("Cookie", cookieHeader)
        ).status,
      ).toBe(200);
      expect(
        (
          await request(app)
            .delete(
              `/api/projects/${projectId}/endpoints/${endpointId}/api-keys/${apiKeyId}`,
            )
            .set("Cookie", cookieHeader)
        ).status,
      ).toBe(204);
      expect(
        (
          await request(app)
            .delete(
              `/api/projects/${projectId}/endpoints/${endpointId}/cors/${corsId}`,
            )
            .set("Cookie", cookieHeader)
        ).status,
      ).toBe(204);
      expect(
        (await request(app).delete("/api/account").set("Cookie", cookieHeader))
          .status,
      ).toBe(204);
    });

    it("enforces cross-user 404 ownership isolation across projects, endpoints, routes, scenarios, and history", async () => {
      const ownerA = await signUpUser("iso-a");
      const ownerB = await signUpUser("iso-b");

      const projRes = await request(app)
        .post("/api/projects")
        .set("Cookie", ownerA.cookieHeader)
        .send({ name: `Isolated Project ${runId}` });
      expect(projRes.status).toBe(201);
      const projectId = projRes.body.project.id as string;
      createdProjectIds.push(projectId);

      const epRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints`)
        .set("Cookie", ownerA.cookieHeader)
        .send({ name: "Isolated Endpoint" });
      expect(epRes.status).toBe(201);
      const endpointId = epRes.body.endpoint.id as string;

      const routeRes = await request(app)
        .post(`/api/projects/${projectId}/endpoints/${endpointId}/routes`)
        .set("Cookie", ownerA.cookieHeader)
        .send({ method: "GET", path: "/secret" });
      expect(routeRes.status).toBe(201);
      const routeId = routeRes.body.route.id as string;

      const scenarioRes = await request(app)
        .post(
          `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios`,
        )
        .set("Cookie", ownerA.cookieHeader)
        .send({
          name: "Isolated Scenario",
          priority: 1,
          statusCode: 200,
          responseBody: JSON.stringify({ secret: true }),
          conditions: [{ source: "query", property: "k", operator: "exists" }],
        });
      expect(scenarioRes.status).toBe(201);
      const scenarioId = scenarioRes.body.scenario.id as string;

      const ownerBToken = issueDelegatedToken({
        userId: ownerB.userId,
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
      });

      const crossUserRequests = [
        request(app)
          .get(`/api/projects/${projectId}`)
          .set("Authorization", `Bearer ${ownerBToken}`),
        request(app)
          .patch(`/api/projects/${projectId}`)
          .set("Authorization", `Bearer ${ownerBToken}`)
          .send({ name: "Hijacked Project" }),
        request(app)
          .get(`/api/projects/${projectId}/endpoints/${endpointId}`)
          .set("Authorization", `Bearer ${ownerBToken}`),
        request(app)
          .patch(`/api/projects/${projectId}/endpoints/${endpointId}`)
          .set("Authorization", `Bearer ${ownerBToken}`)
          .send({ name: "Hijacked Endpoint" }),
        request(app)
          .get(
            `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}`,
          )
          .set("Authorization", `Bearer ${ownerBToken}`),
        request(app)
          .patch(
            `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}`,
          )
          .set("Authorization", `Bearer ${ownerBToken}`)
          .send({ path: "/hijack" }),
        request(app)
          .get(
            `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
          )
          .set("Authorization", `Bearer ${ownerBToken}`),
        request(app)
          .patch(
            `/api/projects/${projectId}/endpoints/${endpointId}/routes/${routeId}/scenarios/${scenarioId}`,
          )
          .set("Authorization", `Bearer ${ownerBToken}`)
          .send({ name: "Hijacked" }),
        request(app)
          .get(`/api/projects/${projectId}/endpoints/${endpointId}/history`)
          .set("Authorization", `Bearer ${ownerBToken}`),
      ];

      for (const reqPromise of crossUserRequests) {
        const res = await reqPromise;
        expect(res.status).toBe(404);
      }
    });

    it("rejects invalid delegated tokens (iss, aud, mcp aud, sig, exp, typ, deleted user, unconfigured, and 503 jwks outage)", async () => {
      const { userId, cookieHeader } = await signUpUser("invalid-tokens");
      const scopes = ["projects:read"];

      const badTokens = [
        issueDelegatedToken({
          userId,
          scopes,
          issuer: "https://evil.example.com",
        }),
        issueDelegatedToken({
          userId,
          scopes,
          audience: "https://other.example.com",
        }),
        issueDelegatedToken({
          userId,
          scopes,
          audience: mcpResourceUrl,
        }),
        issueDelegatedToken({
          userId,
          scopes,
          signingKey: roguePrivateKey,
        }),
        issueDelegatedToken({
          userId,
          scopes,
          expOffsetSeconds: -30,
        }),
        issueDelegatedToken({
          userId,
          scopes,
          typ: "JWT",
        }),
      ];

      for (const token of badTokens) {
        const res = await request(app)
          .get("/api/projects")
          .set("Authorization", `Bearer ${token}`);
        expect(res.status).toBe(401);
        expect(res.headers["ratelimit-remaining"]).toBeUndefined();
      }

      // Deleted user must be rejected with 401
      const validTokenBeforeDelete = issueDelegatedToken({ userId, scopes });
      expect(
        (await request(app).delete("/api/account").set("Cookie", cookieHeader))
          .status,
      ).toBe(204);
      const deletedUserRes = await request(app)
        .get("/api/projects")
        .set("Authorization", `Bearer ${validTokenBeforeDelete}`);
      expect(deletedUserRes.status).toBe(401);

      // Missing verifier configuration fails closed (401)
      const unconfiguredApp = createApp({
        auth: {
          api: auth.api,
          handler: auth.handler,
        } as unknown as ReturnType<typeof createAuth>,
        db: connection.db,
        authRateLimit: { enabled: false },
      });
      const unconfiguredRes = await request(unconfiguredApp)
        .get("/api/projects")
        .set("Authorization", `Bearer ${validTokenBeforeDelete}`);
      expect(unconfiguredRes.status).toBe(401);

      // JWKS infrastructure failure returns 503 (not 401)
      const failingJwksAuth = {
        api: {
          getSession: auth.api.getSession,
          getJwks: async () => {
            throw new Error("JWKS DB unavailable");
          },
        },
        handler: auth.handler,
      } as unknown as ReturnType<typeof createAuth>;
      const jwksOutageApp = createApp({
        auth: failingJwksAuth,
        authConfig,
        db: connection.db,
        authRateLimit: { enabled: false },
      });
      const outageRes = await request(jwksOutageApp)
        .get("/api/projects")
        .set("Authorization", `Bearer ${validTokenBeforeDelete}`);
      expect(outageRes.status).toBe(503);
    });
  },
);
