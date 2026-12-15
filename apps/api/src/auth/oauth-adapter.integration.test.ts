import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabaseConnection, type DatabaseConnection } from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  oauthClient,
  oauthClientAssertion,
  oauthClientResource,
  oauthConsent,
  oauthResource,
  user,
} from "../db/auth-schema.js";
import { createAuth } from "./auth.js";
import type { AuthConfig } from "./config.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function uniqueId(prefix: string): string {
  return `${prefix}-${randomUUID()}`;
}

function buildTestAuthConfig(overrides?: {
  mcpResourceUrl?: string;
  apiResourceUrl?: string;
}): AuthConfig {
  return {
    baseUrl: "http://127.0.0.1:3001",
    secret: "test-secret-for-oauth-adapter-integration-tests-32chars",
    google: null,
    oauth: {
      frontendUrl: "http://127.0.0.1:3000",
      mcpResourceUrl: overrides?.mcpResourceUrl ?? `https://mcp-${randomUUID()}.example.com`,
      apiResourceUrl: overrides?.apiResourceUrl ?? `https://api-${randomUUID()}.example.com`,
      cookieDomain: null,
      mcpAccessTokenExpiresIn: 900,
      apiAccessTokenExpiresIn: 60,
    },
  };
}

describeWithDatabase("Better Auth OAuth Drizzle adapter integration (shadowapi_test)", () => {
  let connection: DatabaseConnection;

  const createdClientIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdAssertionIds: string[] = [];
  const createdResourceIdentifiers: string[] = [];
  const createdConsentIds: string[] = [];

  beforeAll(() => {
    connection = createDatabaseConnection(getTestDatabaseUrl());
  });

  afterAll(async () => {
    try {
      if (createdConsentIds.length > 0) {
        await connection.db
          .delete(oauthConsent)
          .where(inArray(oauthConsent.id, createdConsentIds));
      }
      if (createdAssertionIds.length > 0) {
        await connection.db
          .delete(oauthClientAssertion)
          .where(inArray(oauthClientAssertion.id, createdAssertionIds));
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
      if (createdUserIds.length > 0) {
        await connection.db.delete(user).where(inArray(user.id, createdUserIds));
      }
    } finally {
      await connection.close();
    }
  });

  it("A. creates, retrieves, updates, and deletes an OAuth client with userId=null, text[], and JSON metadata", async () => {
    const config = buildTestAuthConfig();
    createdResourceIdentifiers.push(config.oauth!.mcpResourceUrl, config.oauth!.apiResourceUrl);

    const auth = createAuth(connection.db, config);
    const ctx = await auth.$context;

    const clientId = uniqueId("cimd-client");
    createdClientIds.push(clientId);

    const created = await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthClient",
      data: {
        clientId,
        name: "Synthetic CIMD Client",
        userId: null,
        redirectUris: ["https://client.example.com/callback", "http://127.0.0.1:4321/cb"],
        scopes: ["projects:read", "endpoints:read"],
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
        metadata: {
          cimd: true,
          clientUri: "https://client.example.com",
          nested: { tier: "synthetic" },
        },
      },
    });

    expect(created.id).toBeTypeOf("string");
    expect(created.clientId).toBe(clientId);
    expect(created.userId).toBeNull();
    expect(created.redirectUris).toEqual([
      "https://client.example.com/callback",
      "http://127.0.0.1:4321/cb",
    ]);
    expect(created.scopes).toEqual(["projects:read", "endpoints:read"]);
    expect(created.metadata).toEqual({
      cimd: true,
      clientUri: "https://client.example.com",
      nested: { tier: "synthetic" },
    });

    const found = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
    });
    expect(found).not.toBeNull();
    expect(found?.clientId).toBe(clientId);
    expect(found?.userId).toBeNull();
    expect(found?.scopes).toEqual(["projects:read", "endpoints:read"]);

    const updated = await ctx.adapter.update<Record<string, unknown>>({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
      update: {
        name: "Updated Synthetic CIMD Client",
        scopes: ["projects:read", "projects:write"],
        metadata: {
          cimd: true,
          clientUri: "https://client.example.com",
          nested: { tier: "updated" },
        },
      },
    });
    expect(updated?.name).toBe("Updated Synthetic CIMD Client");
    expect(updated?.scopes).toEqual(["projects:read", "projects:write"]);
    expect(updated?.metadata).toEqual({
      cimd: true,
      clientUri: "https://client.example.com",
      nested: { tier: "updated" },
    });

    const foundAfterUpdate = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
    });
    expect(foundAfterUpdate).not.toBeNull();
    expect(foundAfterUpdate?.name).toBe("Updated Synthetic CIMD Client");
    expect(foundAfterUpdate?.scopes).toEqual(["projects:read", "projects:write"]);
    expect(foundAfterUpdate?.metadata).toEqual({
      cimd: true,
      clientUri: "https://client.example.com",
      nested: { tier: "updated" },
    });
    expect(foundAfterUpdate?.userId).toBeNull();
    expect(foundAfterUpdate?.redirectUris).toEqual([
      "https://client.example.com/callback",
      "http://127.0.0.1:4321/cb",
    ]);

    // Link client to one of the seeded resources to verify cleanup on client deletion
    const seededResource = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthResource",
      where: [{ field: "identifier", value: config.oauth!.mcpResourceUrl }],
    });
    expect(seededResource).not.toBeNull();

    await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthClientResource",
      data: {
        clientId,
        resourceId: config.oauth!.mcpResourceUrl,
      },
    });

    await ctx.adapter.delete({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
    });

    const afterDelete = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthClient",
      where: [{ field: "clientId", value: clientId }],
    });
    expect(afterDelete).toBeNull();

    const remainingLinks = await connection.db
      .select()
      .from(oauthClientResource)
      .where(eq(oauthClientResource.clientId, clientId));
    expect(remainingLinks).toHaveLength(0);
  });

  it("B. creates, retrieves, updates, and deletes OAuth consent with null referenceId", async () => {
    const config = buildTestAuthConfig();
    createdResourceIdentifiers.push(config.oauth!.mcpResourceUrl, config.oauth!.apiResourceUrl);

    const auth = createAuth(connection.db, config);
    const ctx = await auth.$context;

    const testUser = await ctx.adapter.create<Record<string, unknown>>({
      model: "user",
      data: {
        email: `${uniqueId("consent-user")}@example.com`,
        name: "Consent Test User",
        emailVerified: true,
      },
    });
    const userId = testUser.id as string;
    createdUserIds.push(userId);

    const clientId = uniqueId("consent-client");
    createdClientIds.push(clientId);
    await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthClient",
      data: {
        clientId,
        name: "Consent Test Client",
        userId: null,
        redirectUris: ["https://client.example.com/callback"],
        scopes: ["projects:read", "projects:write"],
      },
    });

    const consent = await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthConsent",
      data: {
        clientId,
        userId,
        referenceId: null,
        scopes: ["projects:read"],
      },
    });
    const consentId = consent.id as string;
    createdConsentIds.push(consentId);

    expect(consent.clientId).toBe(clientId);
    expect(consent.userId).toBe(userId);
    expect(consent.referenceId).toBeNull();
    expect(consent.scopes).toEqual(["projects:read"]);

    const found = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthConsent",
      where: [
        { field: "clientId", value: clientId },
        { field: "userId", value: userId },
        { field: "referenceId", value: null },
      ],
    });
    expect(found).not.toBeNull();
    expect(found?.id).toBe(consentId);
    expect(found?.referenceId).toBeNull();

    const updated = await ctx.adapter.update<Record<string, unknown>>({
      model: "oauthConsent",
      where: [{ field: "id", value: consentId }],
      update: {
        scopes: ["projects:read", "projects:write"],
      },
    });
    expect(updated?.scopes).toEqual(["projects:read", "projects:write"]);
    expect(updated?.referenceId).toBeNull();

    const foundAfterUpdate = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthConsent",
      where: [
        { field: "clientId", value: clientId },
        { field: "userId", value: userId },
        { field: "referenceId", value: null },
      ],
    });
    expect(foundAfterUpdate).not.toBeNull();
    expect(foundAfterUpdate?.id).toBe(consentId);
    expect(foundAfterUpdate?.scopes).toEqual(["projects:read", "projects:write"]);
    expect(foundAfterUpdate?.referenceId).toBeNull();
    expect(foundAfterUpdate?.clientId).toBe(clientId);
    expect(foundAfterUpdate?.userId).toBe(userId);

    await ctx.adapter.delete({
      model: "oauthConsent",
      where: [{ field: "id", value: consentId }],
    });

    const afterDelete = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthConsent",
      where: [{ field: "id", value: consentId }],
    });
    expect(afterDelete).toBeNull();
  });

  it("C. creates, retrieves, updates, and deletes oauthClientAssertion with a UUID-formatted identifier in the text primary key", async () => {
    const config = buildTestAuthConfig();
    createdResourceIdentifiers.push(config.oauth!.mcpResourceUrl, config.oauth!.apiResourceUrl);

    const auth = createAuth(connection.db, config);
    const ctx = await auth.$context;

    const assertionId = randomUUID();
    createdAssertionIds.push(assertionId);
    const initialExpiresAt = new Date(Date.now() + 60_000);
    const updatedExpiresAt = new Date(Date.now() + 120_000);

    const created = await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthClientAssertion",
      data: {
        id: assertionId,
        expiresAt: initialExpiresAt,
      },
      forceAllowId: true,
    });

    // Confirm forceAllowId preserves the caller-supplied ID in the text primary key
    expect(created.id).toBe(assertionId);

    const found = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthClientAssertion",
      where: [{ field: "id", value: assertionId }],
    });
    expect(found).not.toBeNull();
    expect(found?.id).toBe(assertionId);

    const updated = await ctx.adapter.update<Record<string, unknown>>({
      model: "oauthClientAssertion",
      where: [{ field: "id", value: assertionId }],
      update: {
        expiresAt: updatedExpiresAt,
      },
    });
    expect(updated?.id).toBe(assertionId);
    expect(new Date(updated?.expiresAt as string | Date).getTime()).toBe(updatedExpiresAt.getTime());

    await ctx.adapter.delete({
      model: "oauthClientAssertion",
      where: [{ field: "id", value: assertionId }],
    });

    const afterDelete = await ctx.adapter.findOne<Record<string, unknown>>({
      model: "oauthClientAssertion",
      where: [{ field: "id", value: assertionId }],
    });
    expect(afterDelete).toBeNull();
  });

  it("D. initializes createAuth() repeatedly without duplicating or overwriting oauthResource rows and preserves client-resource links", async () => {
    const mcpUrl = `https://mcp-${randomUUID()}.example.com`;
    const apiUrl = `https://api-${randomUUID()}.example.com`;
    createdResourceIdentifiers.push(mcpUrl, apiUrl);

    const config = buildTestAuthConfig({
      mcpResourceUrl: mcpUrl,
      apiResourceUrl: apiUrl,
    });

    // First initialization seeds resources
    const auth1 = createAuth(connection.db, config);
    const ctx1 = await auth1.$context;

    // Second initialization with same config must not duplicate resources
    const auth2 = createAuth(connection.db, config);
    const ctx2 = await auth2.$context;

    const mcpRows = await ctx2.adapter.findMany<Record<string, unknown>>({
      model: "oauthResource",
      where: [{ field: "identifier", value: mcpUrl }],
    });
    const apiRows = await ctx2.adapter.findMany<Record<string, unknown>>({
      model: "oauthResource",
      where: [{ field: "identifier", value: apiUrl }],
    });

    expect(mcpRows).toHaveLength(1);
    expect(apiRows).toHaveLength(1);
    expect(mcpRows[0]?.identifier).toBe(mcpUrl);
    expect(apiRows[0]?.identifier).toBe(apiUrl);

    // Modify existing resource name and re-initialize to confirm insertOnly does not overwrite
    await ctx1.adapter.update({
      model: "oauthResource",
      where: [{ field: "identifier", value: mcpUrl }],
      update: {
        name: "Custom Preserved MCP Resource Name",
      },
    });

    const auth3 = createAuth(connection.db, config);
    const ctx3 = await auth3.$context;

    const mcpAfterReinit = await ctx3.adapter.findOne<Record<string, unknown>>({
      model: "oauthResource",
      where: [{ field: "identifier", value: mcpUrl }],
    });
    expect(mcpAfterReinit?.name).toBe("Custom Preserved MCP Resource Name");

    // Verify client-resource relationship remains valid across repeated initialization
    const clientId = uniqueId("resource-link-client");
    createdClientIds.push(clientId);
    await ctx3.adapter.create<Record<string, unknown>>({
      model: "oauthClient",
      data: {
        clientId,
        name: "Resource Link Test Client",
        userId: null,
        redirectUris: ["https://client.example.com/callback"],
        scopes: ["projects:read"],
      },
    });

    const link = await ctx3.adapter.create<Record<string, unknown>>({
      model: "oauthClientResource",
      data: {
        clientId,
        resourceId: mcpUrl,
      },
    });
    expect(link.clientId).toBe(clientId);
    expect(link.resourceId).toBe(mcpUrl);

    const queriedLinks = await ctx3.adapter.findMany<Record<string, unknown>>({
      model: "oauthClientResource",
      where: [{ field: "clientId", value: clientId }],
    });
    expect(queriedLinks).toHaveLength(1);
    expect(queriedLinks[0]?.resourceId).toBe(mcpUrl);
  });
});
