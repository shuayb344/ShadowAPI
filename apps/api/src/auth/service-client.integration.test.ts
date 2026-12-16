import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  oauthClient,
  oauthClientResource,
  oauthResource,
  user,
} from "../db/schema.js";
import { createAuth, SHADOWAPI_OAUTH_SCOPES } from "./auth.js";
import type { AuthConfig, McpServiceClientConfig } from "./config.js";
import {
  hashOAuthClientSecret,
  MCP_SERVICE_CLIENT_AUTH_METHOD,
  MCP_SERVICE_CLIENT_GRANT_TYPE,
  McpServiceClientConflictError,
  provisionMcpServiceClient,
} from "./service-client.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase(
  "MCP Service Client Provisioning (shadowapi_test)",
  () => {
    let connection: DatabaseConnection;

    const createdClientIds: string[] = [];
    const createdResourceIdentifiers: string[] = [];
    const createdUserIds: string[] = [];

    function createTestContext(suffix = randomUUID()) {
      const mcpResourceUrl = `https://mcp-${suffix}.example.com`;
      const apiResourceUrl = `https://api-${suffix}.example.com`;
      const clientId = `mcp-service-${suffix}`;
      const clientSecret = `secret-${suffix}-at-least-32-bytes-long!`;

      createdClientIds.push(clientId);
      createdResourceIdentifiers.push(mcpResourceUrl, apiResourceUrl);

      const authConfig: AuthConfig = {
        baseUrl: "http://127.0.0.1:3001",
        secret: "test-auth-secret-for-service-client-provisioning-32bytes!",
        google: null,
        oauth: {
          frontendUrl: "http://127.0.0.1:3000",
          mcpResourceUrl,
          apiResourceUrl,
          cookieDomain: null,
          mcpAccessTokenExpiresIn: 600,
          apiAccessTokenExpiresIn: 60,
        },
      };

      const serviceConfig: McpServiceClientConfig = {
        clientId,
        clientSecret,
      };

      const auth = createAuth(connection.db, authConfig);
      return {
        auth,
        authConfig,
        serviceConfig,
        mcpResourceUrl,
        apiResourceUrl,
      };
    }

    beforeAll(() => {
      connection = createDatabaseConnection(getTestDatabaseUrl());
    });

    afterAll(async () => {
      try {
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
        if (createdUserIds.length > 0) {
          await connection.db
            .delete(user)
            .where(inArray(user.id, createdUserIds));
        }
      } finally {
        await connection.close();
      }
    });

    it("provisions the confidential service client with hashed secret and API resource link only", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();

      const result = await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      expect(result).toEqual({
        status: "created",
        clientId: serviceConfig.clientId,
      });

      const [clientRow] = await connection.db
        .select()
        .from(oauthClient)
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      expect(clientRow).toBeDefined();
      expect(clientRow!.clientId).toBe(serviceConfig.clientId);
      expect(clientRow!.clientSecret).not.toBe(serviceConfig.clientSecret);
      expect(clientRow!.clientSecret).toBe(
        hashOAuthClientSecret(serviceConfig.clientSecret),
      );
      expect(clientRow!.userId).toBeNull();
      expect(clientRow!.disabled).toBe(false);
      expect(clientRow!.tokenEndpointAuthMethod).toBe(
        MCP_SERVICE_CLIENT_AUTH_METHOD,
      );
      expect(clientRow!.grantTypes).toEqual([MCP_SERVICE_CLIENT_GRANT_TYPE]);
      expect(clientRow!.redirectUris).toEqual([]);
      expect(clientRow!.responseTypes).toEqual([]);
      expect(clientRow!.requirePKCE).toBe(false);
      expect(clientRow!.scopes).toEqual([...SHADOWAPI_OAUTH_SCOPES]);

      const resourceLinks = await connection.db
        .select({ resourceId: oauthClientResource.resourceId })
        .from(oauthClientResource)
        .where(eq(oauthClientResource.clientId, serviceConfig.clientId));

      expect(resourceLinks.map((r) => r.resourceId)).toEqual([apiResourceUrl]);
    });

    it("is idempotent on repeated provisioning and accepts an existing compatible client", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();

      const first = await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });
      const second = await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      expect(first.status).toBe("created");
      expect(second.status).toBe("verified");
    });

    it("does not overwrite an existing secret and fails safely on secret mismatch", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();

      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      const originalHash = hashOAuthClientSecret(serviceConfig.clientSecret);
      const rotatedSecret = `rotated-${randomUUID()}-at-least-32-bytes!`;

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: { clientId: serviceConfig.clientId, clientSecret: rotatedSecret },
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(McpServiceClientConflictError);

      const [clientRow] = await connection.db
        .select({ clientSecret: oauthClient.clientSecret })
        .from(oauthClient)
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      expect(clientRow?.clientSecret).toBe(originalHash);
    });

    it("serializes concurrent provisioning calls without duplicate or inconsistent state", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          provisionMcpServiceClient({
            auth,
            db: connection.db,
            config: serviceConfig,
            apiResourceUrl,
            mcpResourceUrl,
          }),
        ),
      );

      const createdCount = results.filter((r) => r.status === "created").length;
      const verifiedCount = results.filter((r) => r.status === "verified").length;
      expect(createdCount).toBe(1);
      expect(verifiedCount).toBe(4);

      const clients = await connection.db
        .select()
        .from(oauthClient)
        .where(eq(oauthClient.clientId, serviceConfig.clientId));
      expect(clients).toHaveLength(1);
    });

    it("rejects public client (none auth method or missing secret)", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await auth.$context;

      await connection.db.insert(oauthClient).values({
        clientId: serviceConfig.clientId,
        clientSecret: null,
        tokenEndpointAuthMethod: "none",
        grantTypes: [MCP_SERVICE_CLIENT_GRANT_TYPE],
        redirectUris: [],
        responseTypes: [],
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
      });

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/client_secret_basic/);
    });

    it("rejects non-null userId", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await auth.$context;

      const [createdUser] = await connection.db
        .insert(user)
        .values({
          name: "Service Client Owner Test",
          email: `owner-${randomUUID()}@example.com`,
        })
        .returning({ id: user.id });
      createdUserIds.push(createdUser.id);

      await connection.db.insert(oauthClient).values({
        clientId: serviceConfig.clientId,
        clientSecret: hashOAuthClientSecret(serviceConfig.clientSecret),
        userId: createdUser.id,
        tokenEndpointAuthMethod: MCP_SERVICE_CLIENT_AUTH_METHOD,
        grantTypes: [MCP_SERVICE_CLIENT_GRANT_TYPE],
        redirectUris: [],
        responseTypes: [],
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
      });

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not be owned by a user/);
    });

    it("rejects disabled client", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ disabled: true })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/is disabled/);
    });

    it("rejects unexpected grant types (authorization_code or refresh_token)", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({
          grantTypes: [MCP_SERVICE_CLIENT_GRANT_TYPE, "authorization_code"],
        })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must allow only/);
    });

    it("rejects configured redirect URIs and response types", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ redirectUris: ["https://evil.example.com/callback"] })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not configure redirect URIs/);

      await connection.db
        .update(oauthClient)
        .set({ redirectUris: [], responseTypes: ["code"] })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not configure response types/);
    });

    it("rejects incorrect scopes", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ scopes: [...SHADOWAPI_OAUTH_SCOPES, "openid"] })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/scopes must match approved ShadowAPI OAuth scopes/);
    });

    it("rejects MCP resource or unexpected resource associations", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db.insert(oauthClientResource).values({
        clientId: serviceConfig.clientId,
        resourceId: mcpResourceUrl,
      });

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not be associated with the MCP resource/);
    });

    it("rejects non-null clientDiscoveryId", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ clientDiscoveryId: "cimd" })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not use client discovery/);
    });

    it("rejects requirePKCE enabled", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ requirePKCE: true })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must have requirePKCE disabled/);
    });

    it("rejects dpopBoundAccessTokens enabled", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ dpopBoundAccessTokens: true })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not require DPoP-bound access tokens/);
    });

    it("rejects non-empty clientCredentialsScopes", async () => {
      const { auth, serviceConfig, apiResourceUrl, mcpResourceUrl } =
        createTestContext();
      await provisionMcpServiceClient({
        auth,
        db: connection.db,
        config: serviceConfig,
        apiResourceUrl,
        mcpResourceUrl,
      });

      await connection.db
        .update(oauthClient)
        .set({ clientCredentialsScopes: ["projects:read"] })
        .where(eq(oauthClient.clientId, serviceConfig.clientId));

      await expect(
        provisionMcpServiceClient({
          auth,
          db: connection.db,
          config: serviceConfig,
          apiResourceUrl,
          mcpResourceUrl,
        }),
      ).rejects.toThrow(/must not configure client_credentials scopes/);
    });
  },
);
