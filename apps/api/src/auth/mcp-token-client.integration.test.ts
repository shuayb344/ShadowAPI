import {
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
} from "node:crypto";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { symmetricEncrypt } from "better-auth/crypto";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ShadowApiClient } from "../../../mcp/src/api/client.js";
import {
  isAuthorizationFailureError,
  isInfrastructureFailureError,
  ShadowApiError,
} from "../../../mcp/src/api/errors.js";
import { exchangeMcpTokenForApiToken } from "../../../mcp/src/auth/token-exchange.js";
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
  user,
} from "../db/schema.js";
import { createAuth, SHADOWAPI_OAUTH_SCOPES } from "./auth.js";
import type { AuthConfig } from "./config.js";
import { provisionMcpServiceClient } from "./service-client.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

describeWithDatabase(
  "MCP Token Exchange + REST Client Integration (shadowapi_test)",
  () => {
    let connection: DatabaseConnection;
    let server: Server;
    let baseApiUrl: string;

    const runId = randomUUID();
    const baseUrl = "http://localhost:3000";
    const frontendUrl = "https://app.test.example.com";
    const mcpResourceUrl = `https://mcp-int-${runId}.example.com`;
    const apiResourceUrl = `https://api-int-${runId}.example.com`;
    const serviceClientId = `mcp-int-svc-${runId}`;
    // Includes +, %, &, =, :, /, and internal spaces to verify RFC 6749 §2.3.1 encoding.
    const serviceClientSecret = `svc+sec%ret&val=ue:path/with spaces-${runId}`;
    const publicClientId = `cimd-int-${runId}`;

    const authConfig: AuthConfig = {
      baseUrl,
      secret: "test-mcp-integration-secret-at-least-32-bytes-long!",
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
    const publicJwk = publicKey.export({ format: "jwk" });
    const privateJwk = privateKey.export({ format: "jwk" });

    const createdUserIds: string[] = [];

    function signMcpSubjectToken(sub: string, scope: string): string {
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: "EdDSA", typ: "at+jwt", kid: jwkId };
      const payload = {
        iss: baseUrl,
        aud: mcpResourceUrl,
        sub,
        azp: publicClientId,
        client_id: publicClientId,
        scope,
        iat: now - 5,
        exp: now + 600,
        jti: randomUUID(),
      };
      const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
      const signature = cryptoSign(
        null,
        Buffer.from(signingInput, "utf8"),
        privateKey,
      ).toString("base64url");
      return `${signingInput}.${signature}`;
    }

    beforeAll(async () => {
      connection = createDatabaseConnection(getTestDatabaseUrl());
      const auth = createAuth(connection.db, authConfig, {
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

      await connection.db.insert(oauthClient).values({
        clientId: publicClientId,
        name: "Test CIMD Client",
        tokenEndpointAuthMethod: "none",
        grantTypes: ["authorization_code"],
        redirectUris: ["https://mcp-client.example.com/callback"],
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
        disabled: false,
      });

      const app = createApp({
        auth,
        authConfig,
        db: connection.db,
        authRateLimit: { enabled: false },
        managementRateLimit: { enabled: false },
      });

      server = http.createServer(app);
      await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
      });
      const port = (server.address() as AddressInfo).port;
      baseApiUrl = `http://127.0.0.1:${port}`;
    });

    afterAll(async () => {
      if (server) {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      }
      if (connection) {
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
        await connection.db
          .delete(oauthClient)
          .where(inArray(oauthClient.clientId, [serviceClientId, publicClientId]));
        await connection.db.delete(jwks).where(inArray(jwks.id, [jwkId]));
        await connection.db
          .delete(oauthResource)
          .where(
            inArray(oauthResource.identifier, [mcpResourceUrl, apiResourceUrl]),
          );
        await connection.close();
      }
    });

    it("exchanges MCP token with reserved-char secret, calls protected API, and enforces boundaries", async () => {
      const [createdUser] = await connection.db
        .insert(user)
        .values({
          name: "MCP Integration User",
          email: `mcp-int-${randomUUID()}@example.com`,
          emailVerified: true,
        })
        .returning();
      createdUserIds.push(createdUser.id);

      await connection.db.insert(oauthConsent).values({
        clientId: publicClientId,
        userId: createdUser.id,
        referenceId: null,
        scopes: ["projects:read"],
        resources: [mcpResourceUrl],
      });

      const [project] = await connection.db
        .insert(projects)
        .values({
          name: "Integration Project",
          ownerId: createdUser.id,
        })
        .returning();

      const mcpToken = signMcpSubjectToken(createdUser.id, "projects:read");
      const mcpConfig = {
        apiBaseUrl: baseApiUrl,
        apiResourceUrl,
        oauthTokenEndpoint: `${baseApiUrl}/api/auth/oauth2/token`,
        serviceClient: {
          clientId: serviceClientId,
          clientSecret: serviceClientSecret,
        },
      };

      // 1 & 2. Exchange succeeds using reserved-character clientSecret.
      const exchanged = await exchangeMcpTokenForApiToken(
        {
          subjectToken: mcpToken,
          scopes: ["projects:read"],
          requestId: "mcp-int-req-1",
        },
        mcpConfig,
      );
      expect(exchanged.expiresIn).toBe(60);
      expect(exchanged.scopes).toEqual(["projects:read"]);

      // 3. Returned API token works against protected management endpoint.
      const apiClient = new ShadowApiClient(mcpConfig);
      const listResponse = await apiClient.get<{
        projects: Array<{ id: string; name: string }>;
      }>("/api/projects", exchanged.accessToken, { requestId: "mcp-int-req-2" });
      expect(listResponse.projects).toHaveLength(1);
      expect(listResponse.projects[0]?.id).toBe(project.id);

      // 4. Original MCP token (wrong audience) is rejected by management endpoint.
      await expect(
        apiClient.get("/api/projects", mcpToken),
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof ShadowApiError &&
          err.code === "unauthorized" &&
          err.status === 401 &&
          isAuthorizationFailureError(err) &&
          !isInfrastructureFailureError(err)
        );
      });

      // 5. Insufficient MCP scope cannot obtain a more privileged API token.
      await expect(
        exchangeMcpTokenForApiToken(
          { subjectToken: mcpToken, scopes: ["projects:write"] },
          mcpConfig,
        ),
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof ShadowApiError &&
          err.code === "insufficient_scope" &&
          isAuthorizationFailureError(err) &&
          !isInfrastructureFailureError(err)
        );
      });

      // 6. Downscoped API token is rejected by write endpoint with 403 insufficient_scope.
      await expect(
        apiClient.post("/api/projects", exchanged.accessToken, {
          name: "Should Fail",
        }),
      ).rejects.toSatisfy((err: unknown) => {
        return (
          err instanceof ShadowApiError &&
          err.code === "insufficient_scope" &&
          err.status === 403 &&
          isAuthorizationFailureError(err) &&
          !isInfrastructureFailureError(err)
        );
      });
    });
  },
);
