import {
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";
import http from "node:http";
import { symmetricEncrypt } from "better-auth/crypto";
import { and, eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  jwks,
  oauthClient,
  oauthConsent,
  oauthResource,
  projects,
  session,
  user,
} from "../db/schema.js";
import { createAuth, SHADOWAPI_OAUTH_SCOPES } from "./auth.js";
import type { AuthConfig } from "./config.js";
import {
  hashOAuthClientSecret,
  MCP_SERVICE_CLIENT_GRANT_TYPE,
  provisionMcpServiceClient,
} from "./service-client.js";
import {
  RFC8693_ACCESS_TOKEN_TYPE,
  RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
} from "./token-exchange.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function decodeJwtParts(token: string) {
  const [headerSeg, payloadSeg] = token.split(".");
  return {
    header: JSON.parse(
      Buffer.from(headerSeg!, "base64url").toString("utf8"),
    ) as Record<string, unknown>,
    payload: JSON.parse(
      Buffer.from(payloadSeg!, "base64url").toString("utf8"),
    ) as Record<string, unknown>,
  };
}

describeWithDatabase(
  "RFC 8693 Token Exchange Grant Integration (shadowapi_test)",
  () => {
    let connection: DatabaseConnection;
    let auth: ReturnType<typeof createAuth>;
    let app: ReturnType<typeof createApp>;

    const runId = randomUUID();
    const baseUrl = "http://localhost:3000";
    const frontendUrl = "https://app.test.example.com";
    const mcpResourceUrl = `https://mcp-${runId}.example.com`;
    const apiResourceUrl = `https://api-${runId}.example.com`;
    const serviceClientId = `mcp-service-${runId}`;
    const serviceClientSecret = `service-secret-${runId}-at-least-32-bytes!`;
    const otherClientId = `other-conf-client-${runId}`;
    const otherClientSecret = `other-secret-${runId}-at-least-32-bytes!`;
    const publicClientId = `cimd-client-${runId}`;
    const disabledClientId = `disabled-client-${runId}`;

    const authConfig: AuthConfig = {
      baseUrl,
      secret: "test-token-exchange-integration-secret-at-least-32-bytes!",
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
    const privateJwk = privateKey.export({ format: "jwk" });

    const createdJwkIds: string[] = [];
    const createdUserIds: string[] = [];
    const createdClientIds: string[] = [
      serviceClientId,
      otherClientId,
      publicClientId,
      disabledClientId,
    ];
    const createdResourceIdentifiers: string[] = [
      mcpResourceUrl,
      apiResourceUrl,
    ];

    function basicAuthHeader(clientId: string, secret: string): string {
      return `Basic ${Buffer.from(`${clientId}:${secret}`, "utf8").toString("base64")}`;
    }

    function signMcpSubjectToken(params: {
      sub: string;
      azp?: string;
      iss?: string;
      aud?: unknown;
      scope?: string;
      typ?: string;
      alg?: string;
      expOffsetSeconds?: number;
      sid?: string;
      signingKey?: KeyObject;
    }): string {
      const now = Math.floor(Date.now() / 1000);
      const header = {
        alg: params.alg ?? "EdDSA",
        typ: params.typ ?? "at+jwt",
        kid: jwkId,
      };
      const payload: Record<string, unknown> = {
        iss: params.iss ?? baseUrl,
        aud: params.aud === undefined ? mcpResourceUrl : params.aud,
        sub: params.sub,
        azp: params.azp ?? publicClientId,
        client_id: params.azp ?? publicClientId,
        scope: params.scope ?? "projects:read endpoints:read",
        iat: now - 5,
        exp: now + (params.expOffsetSeconds ?? 600),
        jti: randomUUID(),
        ...(params.sid ? { sid: params.sid } : {}),
      };
      const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
      const signature = cryptoSign(
        null,
        Buffer.from(signingInput, "utf8"),
        params.signingKey ?? privateKey,
      ).toString("base64url");
      return `${signingInput}.${signature}`;
    }

    async function createUserWithConsent(options?: {
      scopes?: string[];
      resources?: string[];
      withSession?: boolean;
      referenceId?: string | null;
    }) {
      const [createdUser] = await connection.db
        .insert(user)
        .values({
          name: "Token Exchange Test User",
          email: `te-user-${randomUUID()}@example.com`,
          emailVerified: true,
        })
        .returning();
      createdUserIds.push(createdUser.id);

      let sessionId: string | undefined;
      if (options?.withSession) {
        const [createdSession] = await connection.db
          .insert(session)
          .values({
            token: `sess-${randomUUID()}`,
            userId: createdUser.id,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
          })
          .returning();
        sessionId = createdSession.id;
      }

      await connection.db.insert(oauthConsent).values({
        clientId: publicClientId,
        userId: createdUser.id,
        referenceId: options?.referenceId ?? null,
        scopes: options?.scopes ?? ["projects:read", "endpoints:read"],
        resources: options?.resources ?? [mcpResourceUrl],
      });

      return { userId: createdUser.id, sessionId };
    }

    beforeAll(async () => {
      connection = createDatabaseConnection(getTestDatabaseUrl());
      auth = createAuth(connection.db, authConfig, {
        mcpServiceClientId: serviceClientId,
      });

      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: { clientId: serviceClientId, clientSecret: serviceClientSecret },
        apiResourceUrl,
        mcpResourceUrl,
      });

      const encryptedPrivateKey = await symmetricEncrypt({
        key: authConfig.secret,
        data: JSON.stringify(privateJwk),
      });

      await connection.db.insert(jwks).values({
        id: jwkId,
        publicKey: JSON.stringify(publicJwk),
        privateKey: JSON.stringify(encryptedPrivateKey),
        alg: "EdDSA",
        crv: "Ed25519",
      });
      createdJwkIds.push(jwkId);

      await connection.db.insert(oauthClient).values([
        {
          clientId: publicClientId,
          name: "Test CIMD MCP Client",
          tokenEndpointAuthMethod: "none",
          grantTypes: ["authorization_code"],
          redirectUris: ["https://mcp-client.example.com/callback"],
          scopes: [...SHADOWAPI_OAUTH_SCOPES],
          disabled: false,
        },
        {
          clientId: otherClientId,
          clientSecret: hashOAuthClientSecret(otherClientSecret),
          name: "Arbitrary Confidential Client",
          tokenEndpointAuthMethod: "client_secret_basic",
          grantTypes: [MCP_SERVICE_CLIENT_GRANT_TYPE],
          redirectUris: [],
          scopes: [...SHADOWAPI_OAUTH_SCOPES],
          disabled: false,
        },
        {
          clientId: disabledClientId,
          name: "Disabled Originating Client",
          tokenEndpointAuthMethod: "none",
          grantTypes: ["authorization_code"],
          redirectUris: ["https://disabled.example.com/callback"],
          scopes: [...SHADOWAPI_OAUTH_SCOPES],
          disabled: true,
        },
      ]);

      app = createApp({
        auth,
        authConfig,
        db: connection.db,
        authRateLimit: { enabled: false },
        managementRateLimit: { enabled: false },
      });
    });

    afterAll(async () => {
      try {
        if (createdUserIds.length > 0) {
          await connection.db
            .delete(projects)
            .where(inArray(projects.ownerId, createdUserIds));
          await connection.db
            .delete(oauthConsent)
            .where(inArray(oauthConsent.userId, createdUserIds));
          await connection.db
            .delete(user)
            .where(inArray(user.id, createdUserIds));
        }
        if (createdClientIds.length > 0) {
          await connection.db
            .delete(oauthClient)
            .where(inArray(oauthClient.clientId, createdClientIds));
        }
        if (createdResourceIdentifiers.length > 0) {
          await connection.db
            .delete(oauthResource)
            .where(inArray(oauthResource.identifier, createdResourceIdentifiers));
        }
        if (createdJwkIds.length > 0) {
          await connection.db
            .delete(jwks)
            .where(inArray(jwks.id, createdJwkIds));
        }
      } finally {
        await connection.close();
      }
    });

    describe("Successful exchange", () => {
      it("exchanges a valid MCP token for a 60s API-audience JWT with act.sub and works on REST API", async () => {
        const { userId, sessionId } = await createUserWithConsent({
          scopes: ["projects:read", "endpoints:read"],
          withSession: true,
        });

        await connection.db.insert(projects).values({
          name: "MCP Listed Project",
          ownerId: userId,
        });

        const subjectToken = signMcpSubjectToken({
          sub: userId,
          sid: sessionId,
          scope: "projects:read endpoints:read",
        });

        const res = await request(app)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });

        expect(res.status).toBe(200);
        expect(res.body.token_type).toBe("Bearer");
        expect(res.body.expires_in).toBe(60);
        expect(res.body.scope).toBe("projects:read");
        expect(res.body.refresh_token).toBeUndefined();
        expect(res.body.id_token).toBeUndefined();

        const { header, payload } = decodeJwtParts(res.body.access_token);
        expect(header.typ).toBe("at+jwt");
        expect(header.alg).toBe("EdDSA");
        expect(payload.sub).toBe(userId);
        expect(payload.azp).toBe(serviceClientId);
        expect(payload.client_id).toBe(serviceClientId);
        expect(payload.act).toEqual({ sub: serviceClientId });
        expect(payload.aud).toBe(apiResourceUrl);
        expect(payload.scope).toBe("projects:read");
        expect(Number(payload.exp) - Number(payload.iat)).toBe(60);

        // Resulting delegated token works against GET /api/projects (projects:read)
        const listRes = await request(app)
          .get("/api/projects")
          .set("Authorization", `Bearer ${res.body.access_token}`);
        expect(listRes.status).toBe(200);
        expect(listRes.body.projects).toHaveLength(1);

        // Downscoped token is rejected on POST /api/projects (missing projects:write)
        const createRes = await request(app)
          .post("/api/projects")
          .set("Authorization", `Bearer ${res.body.access_token}`)
          .send({ name: "Should Fail" });
        expect(createRes.status).toBe(403);
      });

      it("accepts optional audience and requested_token_type matching the approved API values", async () => {
        const { userId } = await createUserWithConsent({
          scopes: ["projects:read"],
        });
        const subjectToken = signMcpSubjectToken({
          sub: userId,
          scope: "projects:read",
        });

        const res = await request(app)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            requested_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            audience: apiResourceUrl,
            scope: "projects:read",
          });

        expect(res.status).toBe(200);
        expect(res.body.scope).toBe("projects:read");
      });
    });

    describe("Request validation", () => {
      it("rejects missing/invalid parameters, repeated params, actor_token, wrong resource/audience, and disallowed scopes", async () => {
        const { userId } = await createUserWithConsent();
        const subjectToken = signMcpSubjectToken({ sub: userId });

        const cases: Array<{ body: Record<string, string>; expectedError: string }> = [
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "invalid_request",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "invalid_request",
          },
          {
            body: {
              grant_type: "client_credentials",
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "unauthorized_client",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
            },
            expectedError: "invalid_scope",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "",
            },
            expectedError: "invalid_scope",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              actor_token: subjectToken,
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "invalid_request",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "unsupported_token_type",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              requested_token_type: "urn:ietf:params:oauth:token-type:refresh_token",
              resource: apiResourceUrl,
              scope: "projects:read",
            },
            expectedError: "unsupported_token_type",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: mcpResourceUrl,
              scope: "projects:read",
            },
            expectedError: "invalid_target",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              audience: mcpResourceUrl,
              scope: "projects:read",
            },
            expectedError: "invalid_target",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "openid",
            },
            expectedError: "invalid_scope",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "offline_access",
            },
            expectedError: "invalid_scope",
          },
          {
            body: {
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "unknown:scope",
            },
            expectedError: "invalid_scope",
          },
        ];

        for (const testCase of cases) {
          const res = await request(app)
            .post("/api/auth/oauth2/token")
            .set(
              "Authorization",
              basicAuthHeader(serviceClientId, serviceClientSecret),
            )
            .type("form")
            .send(testCase.body);

          expect(res.status).toBe(400);
          expect(res.body.error).toBe(testCase.expectedError);
        }

        // Repeated form parameter (e.g. scope=projects:read&scope=endpoints:read)
        const repeatedRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .set("Content-Type", "application/x-www-form-urlencoded")
          .send(
            new URLSearchParams([
              ["grant_type", RFC8693_TOKEN_EXCHANGE_GRANT_TYPE],
              ["subject_token", subjectToken],
              ["subject_token_type", RFC8693_ACCESS_TOKEN_TYPE],
              ["resource", apiResourceUrl],
              ["scope", "projects:read"],
              ["scope", "endpoints:read"],
            ]).toString(),
          );
        expect(repeatedRes.status).toBe(400);
        expect(repeatedRes.body.error).toBe("invalid_request");

        // Percent-encoded duplicate parameter names (scop%65 + scope)
        const encodedDupRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .set("Content-Type", "application/x-www-form-urlencoded")
          .send(
            `grant_type=${encodeURIComponent(RFC8693_TOKEN_EXCHANGE_GRANT_TYPE)}` +
              `&subject_token=${encodeURIComponent(subjectToken)}` +
              `&subject_token_type=${encodeURIComponent(RFC8693_ACCESS_TOKEN_TYPE)}` +
              `&resource=${encodeURIComponent(apiResourceUrl)}` +
              `&scop%65=projects:read&scope=endpoints:read`,
          );
        expect(encodedDupRes.status).toBe(400);
        expect(encodedDupRes.body.error).toBe("invalid_request");

        // Unknown form parameter
        const unknownParamRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
            unexpected_field: "evil",
          });
        expect(unknownParamRes.status).toBe(400);
        expect(unknownParamRes.body.error).toBe("invalid_request");
      });

      it("rejects oversized form bodies (Content-Length and chunked > 16 KiB) with HTTP 413", async () => {
        const oversizedBody = `grant_type=${RFC8693_TOKEN_EXCHANGE_GRANT_TYPE}&subject_token=${"a".repeat(17 * 1024)}`;

        // 1. Declared Content-Length > 16 KiB
        const clRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .set("Content-Type", "application/x-www-form-urlencoded")
          .send(oversizedBody);
        expect(clRes.status).toBe(413);
        expect(clRes.body.error).toBe("Payload Too Large");

        // 2. Chunked request without Content-Length > 16 KiB
        const server = await new Promise<http.Server>((resolve) => {
          const s = app.listen(0, () => resolve(s));
        });
        const address = server.address();
        const port = typeof address === "object" && address !== null ? address.port : 0;

        try {
          const chunkedRes = await new Promise<{ status: number; body: Record<string, unknown> }>(
            (resolve, reject) => {
              const req = http.request(
                {
                  port,
                  path: "/api/auth/oauth2/token",
                  method: "POST",
                  headers: {
                    Authorization: basicAuthHeader(serviceClientId, serviceClientSecret),
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Transfer-Encoding": "chunked",
                  },
                },
                (res) => {
                  let data = "";
                  res.on("data", (chunk) => {
                    data += chunk;
                  });
                  res.on("end", () => {
                    try {
                      resolve({
                        status: res.statusCode ?? 0,
                        body: JSON.parse(data) as Record<string, unknown>,
                      });
                    } catch (err) {
                      reject(err);
                    }
                  });
                },
              );
              req.on("error", reject);
              req.write(`grant_type=${RFC8693_TOKEN_EXCHANGE_GRANT_TYPE}&subject_token=`);
              req.write("b".repeat(10 * 1024));
              req.write("b".repeat(8 * 1024));
              req.end();
            },
          );

          expect(chunkedRes.status).toBe(413);
          expect(chunkedRes.body.error).toBe("Payload Too Large");
        } finally {
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      });
    });

    describe("Subject-token validation", () => {
      it("rejects invalid signature, expired, wrong iss/aud/typ/alg, array aud, sub===azp, deleted user, inactive session, disabled client", async () => {
        const { userId, sessionId } = await createUserWithConsent({
          withSession: true,
        });

        const invalidTokens = [
          signMcpSubjectToken({ sub: userId, signingKey: roguePrivateKey }),
          signMcpSubjectToken({ sub: userId, expOffsetSeconds: -30 }),
          signMcpSubjectToken({ sub: userId, iss: "https://evil.example.com" }),
          signMcpSubjectToken({ sub: userId, aud: apiResourceUrl }),
          signMcpSubjectToken({ sub: userId, aud: [mcpResourceUrl] }),
          signMcpSubjectToken({ sub: userId, typ: "JWT" }),
          signMcpSubjectToken({ sub: userId, alg: "RS256" }),
          signMcpSubjectToken({ sub: "not-a-uuid" }),
          signMcpSubjectToken({ sub: publicClientId, azp: publicClientId }),
          signMcpSubjectToken({ sub: randomUUID() }), // non-existent / deleted user
          signMcpSubjectToken({ sub: userId, azp: disabledClientId }),
        ];

        for (const badToken of invalidTokens) {
          const res = await request(app)
            .post("/api/auth/oauth2/token")
            .set(
              "Authorization",
              basicAuthHeader(serviceClientId, serviceClientSecret),
            )
            .type("form")
            .send({
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: badToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            });

          expect(res.status).toBe(400);
          expect(res.body.error).toBe("invalid_grant");
        }

        // Revoke/delete the session and verify sid check rejects exchange
        await connection.db.delete(session).where(eq(session.id, sessionId!));
        const sessionBoundToken = signMcpSubjectToken({
          sub: userId,
          sid: sessionId,
        });
        const revokedSessionRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: sessionBoundToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(revokedSessionRes.status).toBe(400);
        expect(revokedSessionRes.body.error).toBe("invalid_grant");
      });
    });

    describe("Authorization and consent", () => {
      it("enforces consent existence, MCP resource, referenceId=null, and scope intersection", async () => {
        // 1. Reference-ID-only consent must not satisfy null-reference requirement
        const { userId: refUserId } = await createUserWithConsent({
          referenceId: "org-123",
        });
        const refToken = signMcpSubjectToken({ sub: refUserId });
        const refRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: refToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(refRes.status).toBe(400);
        expect(refRes.body.error).toBe("invalid_grant");

        // 2. Consent without MCP resource
        const { userId: noMcpUserId } = await createUserWithConsent({
          resources: [apiResourceUrl],
        });
        const noMcpRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: signMcpSubjectToken({ sub: noMcpUserId }),
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(noMcpRes.status).toBe(400);
        expect(noMcpRes.body.error).toBe("invalid_grant");

        // 3. Scope escalation vs subject token & consent downgrade
        const { userId } = await createUserWithConsent({
          scopes: ["projects:read"],
        });
        const token = signMcpSubjectToken({
          sub: userId,
          scope: "projects:read",
        });

        const escRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: token,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:write",
          });
        expect(escRes.status).toBe(400);
        expect(escRes.body.error).toBe("invalid_scope");

        // Revoke consent in DB and verify exchange fails immediately
        await connection.db
          .delete(oauthConsent)
          .where(
            and(
              eq(oauthConsent.userId, userId),
              eq(oauthConsent.clientId, publicClientId),
            ),
          );

        const revokedRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set(
            "Authorization",
            basicAuthHeader(serviceClientId, serviceClientSecret),
          )
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: token,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(revokedRes.status).toBe(400);
        expect(revokedRes.body.error).toBe("invalid_grant");

        // 4. Service-client scope mismatch (service client lacks endpoints:read)
        const restrictedAuth = createAuth(connection.db, authConfig, {
          mcpServiceClientId: serviceClientId,
        });
        const restrictedApp = createApp({
          auth: restrictedAuth,
          authConfig,
          db: connection.db,
          authRateLimit: { enabled: false },
          oauthTokenRateLimit: { enabled: false },
          managementRateLimit: { enabled: false },
        });

        await connection.db
          .update(oauthClient)
          .set({ scopes: ["projects:read"] })
          .where(eq(oauthClient.clientId, serviceClientId));

        try {
          const { userId: mismatchUserId } = await createUserWithConsent({
            scopes: ["projects:read", "endpoints:read"],
          });
          const mismatchToken = signMcpSubjectToken({
            sub: mismatchUserId,
            scope: "projects:read endpoints:read",
          });
          const mismatchRes = await request(restrictedApp)
            .post("/api/auth/oauth2/token")
            .set(
              "Authorization",
              basicAuthHeader(serviceClientId, serviceClientSecret),
            )
            .type("form")
            .send({
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: mismatchToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "endpoints:read",
            });
          expect(mismatchRes.status).toBe(400);
          expect(mismatchRes.body.error).toBe("invalid_scope");
        } finally {
          await connection.db
            .update(oauthClient)
            .set({ scopes: [...SHADOWAPI_OAUTH_SCOPES] })
            .where(eq(oauthClient.clientId, serviceClientId));
        }
      });
    });

    describe("Client authentication", () => {
      it("rejects invalid secret, arbitrary client, public client, and unsupported auth method", async () => {
        const { userId } = await createUserWithConsent();
        const subjectToken = signMcpSubjectToken({ sub: userId });

        // Wrong secret
        const wrongSecretRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, "wrong-secret"))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(wrongSecretRes.status).toBe(401);
        expect(wrongSecretRes.body.error).toBe("invalid_client");

        // Arbitrary confidential client (not designated MCP service client)
        const otherClientRes = await request(app)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(otherClientId, otherClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(otherClientRes.status).toBe(400);
        expect(otherClientRes.body.error).toBe("unauthorized_client");

        // Public client
        const publicRes = await request(app)
          .post("/api/auth/oauth2/token")
          .type("form")
          .send({
            client_id: publicClientId,
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(publicRes.status).toBe(400);
        expect(publicRes.body.error).toBe("invalid_client");

        // Unsupported client_secret_post for client registered with client_secret_basic
        const postAuthRes = await request(app)
          .post("/api/auth/oauth2/token")
          .type("form")
          .send({
            client_id: serviceClientId,
            client_secret: serviceClientSecret,
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(postAuthRes.status).toBe(400);
        expect(postAuthRes.body.error).toBe("invalid_client");
      });
    });

    describe("Three-layer rate limiting", () => {
      it("enforces Layer A (pre-auth IP) independently from general auth endpoints", async () => {
        const limitedApp = createApp({
          auth,
          authConfig,
          db: connection.db,
          oauthTokenRateLimit: {
            windowMs: 60_000,
            maxRequests: 2,
          },
          managementRateLimit: { enabled: false },
        });

        const { userId } = await createUserWithConsent();
        const subjectToken = signMcpSubjectToken({ sub: userId });

        for (let i = 0; i < 2; i++) {
          const okRes = await request(limitedApp)
            .post("/api/auth/oauth2/token")
            .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
            .type("form")
            .send({
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            });
          expect(okRes.status).toBe(200);
          expect(okRes.headers["ratelimit-limit"]).toBe("2");
        }

        const blockedRes = await request(limitedApp)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(blockedRes.status).toBe(429);
        expect(blockedRes.headers["retry-after"]).toBeDefined();

        // General auth endpoints (e.g. GET /api/auth/ok) remain unaffected
        const generalRes = await request(limitedApp).get("/api/auth/ok");
        expect(generalRes.status).toBe(200);
      });

      it("enforces Layer B (authenticated client) and failed auth does not consume client quota", async () => {
        const clientLimitedAuth = createAuth(connection.db, authConfig, {
          mcpServiceClientId: serviceClientId,
          tokenExchangeRateLimit: {
            client: { windowMs: 60_000, maxRequests: 2 },
            user: { enabled: false },
          },
        });
        const clientLimitedApp = createApp({
          auth: clientLimitedAuth,
          authConfig,
          db: connection.db,
          authRateLimit: { enabled: false },
          oauthTokenRateLimit: { enabled: false },
          managementRateLimit: { enabled: false },
        });

        const { userId } = await createUserWithConsent();
        const subjectToken = signMcpSubjectToken({ sub: userId });

        // Failed client auth must NOT consume client quota
        const badAuthRes = await request(clientLimitedApp)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, "wrong-secret"))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(badAuthRes.status).toBe(401);

        // Next 2 valid requests still succeed
        for (let i = 0; i < 2; i++) {
          const okRes = await request(clientLimitedApp)
            .post("/api/auth/oauth2/token")
            .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
            .type("form")
            .send({
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: subjectToken,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            });
          expect(okRes.status).toBe(200);
        }

        // 3rd valid request hits Layer B limit
        const blockedRes = await request(clientLimitedApp)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: subjectToken,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(blockedRes.status).toBe(429);
      });

      it("enforces Layer C (validated user) independently across different users", async () => {
        const userLimitedAuth = createAuth(connection.db, authConfig, {
          mcpServiceClientId: serviceClientId,
          tokenExchangeRateLimit: {
            client: { enabled: false },
            user: { windowMs: 60_000, maxRequests: 2 },
          },
        });
        const userLimitedApp = createApp({
          auth: userLimitedAuth,
          authConfig,
          db: connection.db,
          authRateLimit: { enabled: false },
          oauthTokenRateLimit: { enabled: false },
          managementRateLimit: { enabled: false },
        });

        const { userId: userA } = await createUserWithConsent();
        const { userId: userB } = await createUserWithConsent();
        const tokenA = signMcpSubjectToken({ sub: userA });
        const tokenB = signMcpSubjectToken({ sub: userB });

        for (let i = 0; i < 2; i++) {
          const resA = await request(userLimitedApp)
            .post("/api/auth/oauth2/token")
            .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
            .type("form")
            .send({
              grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
              subject_token: tokenA,
              subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
              resource: apiResourceUrl,
              scope: "projects:read",
            });
          expect(resA.status).toBe(200);
        }

        // User A is now rate limited
        const blockedA = await request(userLimitedApp)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: tokenA,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(blockedA.status).toBe(429);

        // User B remains completely unaffected
        const okB = await request(userLimitedApp)
          .post("/api/auth/oauth2/token")
          .set("Authorization", basicAuthHeader(serviceClientId, serviceClientSecret))
          .type("form")
          .send({
            grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
            subject_token: tokenB,
            subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
            resource: apiResourceUrl,
            scope: "projects:read",
          });
        expect(okB.status).toBe(200);
      });
    });
  },
);
