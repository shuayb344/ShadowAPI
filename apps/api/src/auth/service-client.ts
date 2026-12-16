import { createHash, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";

import type { Database } from "../db/client.js";
import {
  oauthClient,
  oauthClientResource,
  oauthResource,
} from "../db/schema.js";
import { SHADOWAPI_OAUTH_SCOPES, type Auth } from "./auth.js";
import type { McpServiceClientConfig } from "./config.js";

export const MCP_SERVICE_CLIENT_GRANT_TYPE =
  "urn:ietf:params:oauth:grant-type:token-exchange";
export const MCP_SERVICE_CLIENT_AUTH_METHOD = "client_secret_basic";
export const MCP_SERVICE_CLIENT_ADVISORY_LOCK_ID = 760120260401;

export class McpServiceClientConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpServiceClientConflictError";
  }
}

export interface ProvisionMcpServiceClientOptions {
  auth: Auth;
  db: Database;
  config: McpServiceClientConfig;
  apiResourceUrl: string;
  mcpResourceUrl: string;
}

export interface ProvisionMcpServiceClientResult {
  status: "created" | "verified";
  clientId: string;
}

/**
 * Hashes an OAuth client secret using Better Auth 1.7.15's exact `defaultHasher`
 * format: unpadded base64url(SHA-256(utf8(secret))).
 */
export function hashOAuthClientSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("base64url");
}

function constantTimeHashEquals(storedHash: string, expectedHash: string): boolean {
  const storedBuf = Buffer.from(storedHash, "utf8");
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  if (storedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(storedBuf, expectedBuf);
}

function hasExactStringArray(
  actual: readonly string[] | null | undefined,
  expected: readonly string[],
): boolean {
  if (!actual || actual.length !== expected.length) {
    return false;
  }
  return expected.every((value, index) => actual[index] === value);
}

function hasExactScopeSet(
  actual: readonly string[] | null | undefined,
  expected: readonly string[],
): boolean {
  if (!actual || actual.length !== expected.length) {
    return false;
  }
  const actualSet = new Set(actual);
  if (actualSet.size !== expected.length) {
    return false;
  }
  return expected.every((scope) => actualSet.has(scope));
}

function assertServiceClientInvariants(
  existing: typeof oauthClient.$inferSelect,
  expectedSecretHash: string,
): void {
  if (existing.userId !== null) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not be owned by a user`,
    );
  }

  if (existing.disabled === true) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" is disabled`,
    );
  }

  if (existing.tokenEndpointAuthMethod !== MCP_SERVICE_CLIENT_AUTH_METHOD) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must use ${MCP_SERVICE_CLIENT_AUTH_METHOD} authentication`,
    );
  }

  if (
    !existing.clientSecret ||
    !constantTimeHashEquals(existing.clientSecret, expectedSecretHash)
  ) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" secret does not match configured MCP_SERVICE_CLIENT_SECRET`,
    );
  }

  if (!hasExactStringArray(existing.grantTypes, [MCP_SERVICE_CLIENT_GRANT_TYPE])) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must allow only the ${MCP_SERVICE_CLIENT_GRANT_TYPE} grant`,
    );
  }

  if ((existing.redirectUris?.length ?? 0) > 0) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not configure redirect URIs`,
    );
  }

  if ((existing.responseTypes?.length ?? 0) > 0) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not configure response types`,
    );
  }

  if (!hasExactScopeSet(existing.scopes, SHADOWAPI_OAUTH_SCOPES)) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" scopes must match approved ShadowAPI OAuth scopes`,
    );
  }

  if (existing.clientDiscoveryId !== null) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not use client discovery`,
    );
  }

  if (existing.requirePKCE !== false) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must have requirePKCE disabled`,
    );
  }

  if (existing.dpopBoundAccessTokens !== false) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not require DPoP-bound access tokens`,
    );
  }

  if ((existing.clientCredentialsScopes?.length ?? 0) > 0) {
    throw new McpServiceClientConflictError(
      `MCP service client "${existing.clientId}" must not configure client_credentials scopes`,
    );
  }
}

/**
 * Idempotently provisions and verifies the dedicated confidential OAuth client
 * representing `apps/mcp` under a PostgreSQL transaction-level advisory lock.
 *
 * Security-critical conflicts (including secret mismatches) fail startup rather
 * than silently overwriting existing database state.
 */
export async function provisionMcpServiceClient({
  auth,
  db,
  config,
  apiResourceUrl,
  mcpResourceUrl,
}: ProvisionMcpServiceClientOptions): Promise<ProvisionMcpServiceClientResult> {
  // Ensure Better Auth has initialized its context and seeded oauth_resource rows.
  await auth.$context;

  const expectedSecretHash = hashOAuthClientSecret(config.clientSecret);

  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${MCP_SERVICE_CLIENT_ADVISORY_LOCK_ID}::bigint)`,
    );

    const [apiResource] = await tx
      .select({ identifier: oauthResource.identifier })
      .from(oauthResource)
      .where(eq(oauthResource.identifier, apiResourceUrl))
      .limit(1);

    if (!apiResource) {
      throw new McpServiceClientConflictError(
        `API OAuth resource "${apiResourceUrl}" is not seeded in auth.oauth_resource`,
      );
    }

    const [existing] = await tx
      .select()
      .from(oauthClient)
      .where(eq(oauthClient.clientId, config.clientId))
      .limit(1);

    if (!existing) {
      await tx.insert(oauthClient).values({
        clientId: config.clientId,
        clientSecret: expectedSecretHash,
        name: "ShadowAPI MCP Service",
        disabled: false,
        userId: null,
        tokenEndpointAuthMethod: MCP_SERVICE_CLIENT_AUTH_METHOD,
        grantTypes: [MCP_SERVICE_CLIENT_GRANT_TYPE],
        responseTypes: [],
        redirectUris: [],
        requirePKCE: false,
        scopes: [...SHADOWAPI_OAUTH_SCOPES],
        clientCredentialsScopes: [],
        dpopBoundAccessTokens: false,
      });

      await tx.insert(oauthClientResource).values({
        clientId: config.clientId,
        resourceId: apiResourceUrl,
      });

      return { status: "created", clientId: config.clientId };
    }

    assertServiceClientInvariants(existing, expectedSecretHash);

    const existingResources = await tx
      .select({ resourceId: oauthClientResource.resourceId })
      .from(oauthClientResource)
      .where(eq(oauthClientResource.clientId, config.clientId));

    const resourceIds = new Set(existingResources.map((r) => r.resourceId));
    if (resourceIds.has(mcpResourceUrl)) {
      throw new McpServiceClientConflictError(
        `MCP service client "${config.clientId}" must not be associated with the MCP resource`,
      );
    }

    for (const resourceId of resourceIds) {
      if (resourceId !== apiResourceUrl) {
        throw new McpServiceClientConflictError(
          `MCP service client "${config.clientId}" has unexpected resource association "${resourceId}"`,
        );
      }
    }

    if (!resourceIds.has(apiResourceUrl)) {
      await tx.insert(oauthClientResource).values({
        clientId: config.clientId,
        resourceId: apiResourceUrl,
      });
    }

    return { status: "verified", clientId: config.clientId };
  });
}
