import {
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
} from "node:crypto";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { symmetricEncrypt } from "better-auth/crypto";
import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { McpConfig } from "../../../mcp/src/config.js";
import {
  MCP_ENDPOINT_PATH,
  shutdownMcpServer,
  startMcpServer,
} from "../../../mcp/src/server.js";
import { createApp } from "../app.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  endpoints,
  jwks,
  oauthClient,
  oauthConsent,
  oauthResource,
  projects,
  routes,
  scenarios,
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

async function parseMcpResponseBody(response: Response): Promise<{
  result?: {
    serverInfo?: { name?: string };
    tools?: Array<{ name: string }>;
    content?: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}> {
  const text = await response.text();
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`Expected SSE data line, got: ${text}`);
    }
    return JSON.parse(dataLine.slice("data: ".length));
  }
  return JSON.parse(text);
}

async function callMcp(
  mcpBaseUrl: string,
  token: string,
  method: string,
  params: Record<string, unknown> = {},
) {
  const response = await fetch(`${mcpBaseUrl}${MCP_ENDPOINT_PATH}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
    }),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: response.status === 200 ? await parseMcpResponseBody(response) : null,
  };
}

describeWithDatabase(
  "Full MCP-to-PostgreSQL E2E Integration (shadowapi_test)",
  () => {
    let connection: DatabaseConnection;
    let apiServer: Server;
    let mcpServer: Server;
    let baseApiUrl: string;
    let baseMcpUrl: string;
    let tokenEndpointRequestCount = 0;

    const runId = randomUUID();
    const baseUrl = "http://localhost:3000";
    const frontendUrl = "https://app.test.example.com";
    const mcpResourceUrl = `https://mcp-e2e-${runId}.example.com`;
    const apiResourceUrl = `https://api-e2e-${runId}.example.com`;
    const serviceClientId = `mcp-e2e-svc-${runId}`;
    const serviceClientSecret = `e2e+sec%ret&val=ue-${runId}-32bytes!!`;
    const publicClientId = `cimd-e2e-${runId}`;

    const authConfig: AuthConfig = {
      baseUrl,
      secret: "test-mcp-e2e-integration-secret-at-least-32-bytes!",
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

    const createdUserIds: string[] = [];

    function signMcpToken(params: {
      sub: string;
      scope: string;
      expOffsetSeconds?: number;
      key?: typeof privateKey;
    }): string {
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: "EdDSA", typ: "at+jwt", kid: jwkId };
      const payload = {
        iss: baseUrl,
        aud: mcpResourceUrl,
        sub: params.sub,
        azp: publicClientId,
        client_id: publicClientId,
        scope: params.scope,
        iat: now - 5,
        exp: now + (params.expOffsetSeconds ?? 600),
        jti: randomUUID(),
      };
      const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
      const signature = cryptoSign(
        null,
        Buffer.from(signingInput, "utf8"),
        params.key ?? privateKey,
      ).toString("base64url");
      return `${signingInput}.${signature}`;
    }

    async function createTestUserWithConsent(scopes: readonly string[]) {
      const [createdUser] = await connection.db
        .insert(user)
        .values({
          name: "E2E MCP User",
          email: `e2e-${randomUUID()}@example.com`,
          emailVerified: true,
        })
        .returning();
      createdUserIds.push(createdUser.id);

      await connection.db.insert(oauthConsent).values({
        clientId: publicClientId,
        userId: createdUser.id,
        referenceId: null,
        scopes: [...scopes],
        resources: [mcpResourceUrl],
      });

      return createdUser.id;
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
        name: "E2E CIMD Client",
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

      apiServer = http.createServer((req, res) => {
        if (
          req.method === "POST" &&
          req.url?.startsWith("/api/auth/oauth2/token")
        ) {
          tokenEndpointRequestCount += 1;
        }
        app(req, res);
      });

      await new Promise<void>((resolve) => {
        apiServer.listen(0, "127.0.0.1", resolve);
      });
      const apiPort = (apiServer.address() as AddressInfo).port;
      baseApiUrl = `http://127.0.0.1:${apiPort}`;

      const mcpConfig: McpConfig = {
        nodeEnv: "test",
        port: 0,
        logLevel: "info",
        mcpResourceUrl,
        apiBaseUrl: baseApiUrl,
        apiResourceUrl,
        oauthIssuerUrl: baseUrl,
        oauthJwksUrl: `${baseApiUrl}/api/auth/jwks`,
        oauthTokenEndpoint: `${baseApiUrl}/api/auth/oauth2/token`,
        serviceClient: {
          clientId: serviceClientId,
          clientSecret: serviceClientSecret,
        },
      };

      mcpServer = await startMcpServer(mcpConfig, { host: "127.0.0.1" });
      const mcpPort = (mcpServer.address() as AddressInfo).port;
      baseMcpUrl = `http://127.0.0.1:${mcpPort}`;
    });

    afterAll(async () => {
      if (mcpServer) {
        await shutdownMcpServer(mcpServer, { timeoutMs: 500 });
      }
      if (apiServer) {
        await new Promise<void>((resolve) => {
          apiServer.close(() => resolve());
          apiServer.closeAllConnections();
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

    it("Test 1: executes full MCP workflow end-to-end against live API and PostgreSQL", async () => {
      const userId = await createTestUserWithConsent(SHADOWAPI_OAUTH_SCOPES);
      const token = signMcpToken({
        sub: userId,
        scope: SHADOWAPI_OAUTH_SCOPES.join(" "),
      });

      // 1. Initialize MCP connection
      const initRes = await callMcp(baseMcpUrl, token, "initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "e2e-client", version: "1.0.0" },
      });
      expect(initRes.status).toBe(200);
      expect(initRes.body?.result?.serverInfo?.name).toBe("shadowapi-mcp");

      // 2. tools/list returns all 14 tools
      const listToolsRes = await callMcp(baseMcpUrl, token, "tools/list");
      expect(listToolsRes.status).toBe(200);
      expect(listToolsRes.body?.result?.tools).toHaveLength(14);

      // 3. create_project
      const createProjRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "create_project",
        arguments: { name: `E2E Project ${runId}` },
      });
      expect(createProjRes.body?.result?.isError).not.toBe(true);
      const createdProject = JSON.parse(
        createProjRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { project: { id: string; name: string } };
      const projectId = createdProject.project.id;

      // 4. list_projects and verify persistence
      const listProjRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "list_projects",
        arguments: {},
      });
      const listedProjects = JSON.parse(
        listProjRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { projects: Array<{ id: string }> };
      expect(listedProjects.projects.some((p) => p.id === projectId)).toBe(true);

      // 5. create_endpoint
      const createEpRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "create_endpoint",
        arguments: { projectId, name: "E2E Endpoint" },
      });
      expect(createEpRes.body?.result?.isError).not.toBe(true);
      const createdEndpoint = JSON.parse(
        createEpRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { endpoint: { id: string; isEnabled: boolean } };
      const endpointId = createdEndpoint.endpoint.id;
      expect(createdEndpoint.endpoint.isEnabled).toBe(true);

      // 6. create_route (also creates default scenario via API)
      const createRouteRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "create_route",
        arguments: { projectId, endpointId, method: "GET", path: "/e2e-check" },
      });
      expect(createRouteRes.body?.result?.isError).not.toBe(true);
      const createdRoute = JSON.parse(
        createRouteRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { route: { id: string } };
      const routeId = createdRoute.route.id;

      // Create a conditional scenario with a real non-null responseBody
      const createScenarioRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "create_scenario",
        arguments: {
          projectId,
          endpointId,
          routeId,
          name: "E2E Conditional",
          priority: 10,
          statusCode: 201,
          responseBody: '{"e2e":"full-body-check"}',
          conditions: [
            { source: "header", property: "x-e2e", operator: "exists" },
          ],
        },
      });
      expect(createScenarioRes.body?.result?.isError).not.toBe(true);
      const createdScenario = JSON.parse(
        createScenarioRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { scenario: { id: string } };
      const scenarioId = createdScenario.scenario.id;

      // 7. list_scenarios strips responseBody
      const listScenRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "list_scenarios",
        arguments: { projectId, endpointId, routeId },
      });
      const listedScenarios = JSON.parse(
        listScenRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { scenarios: Array<Record<string, unknown>> };
      expect(listedScenarios.scenarios.length).toBeGreaterThanOrEqual(2);
      for (const s of listedScenarios.scenarios) {
        expect("responseBody" in s).toBe(false);
      }

      // 8. get_scenario returns full responseBody
      const getScenRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "get_scenario",
        arguments: { projectId, endpointId, routeId, scenarioId },
      });
      const fetchedScenario = JSON.parse(
        getScenRes.body?.result?.content?.[0]?.text ?? "{}",
      ) as { scenario: { responseBody: string | null } };
      expect(fetchedScenario.scenario.responseBody).toBe(
        '{"e2e":"full-body-check"}',
      );

      // 9. update_endpoint with isEnabled: false and confirm: true
      const updateEpRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "update_endpoint",
        arguments: {
          projectId,
          endpointId,
          isEnabled: false,
          confirm: true,
        },
      });
      expect(updateEpRes.body?.result?.isError).not.toBe(true);

      // 10. Verify resulting PostgreSQL state directly
      const [dbEndpoint] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointId));
      expect(dbEndpoint?.isEnabled).toBe(false);

      const [dbRoute] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeId));
      expect(dbRoute?.path).toBe("/e2e-check");

      const dbScenarios = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.routeId, routeId));
      expect(dbScenarios.length).toBe(2);
    });

    it("Test 2: enforces cross-user ownership isolation through the real MCP flow", async () => {
      const userAId = await createTestUserWithConsent(["projects:read", "projects:write"]);
      const userBId = await createTestUserWithConsent(["projects:read"]);

      const [userAProject] = await connection.db
        .insert(projects)
        .values({ name: "User A Private Project", ownerId: userAId })
        .returning();

      const userBToken = signMcpToken({
        sub: userBId,
        scope: "projects:read",
      });

      const res = await callMcp(baseMcpUrl, userBToken, "tools/call", {
        name: "get_project_usage",
        arguments: { projectId: userAProject.id },
      });
      expect(res.status).toBe(200);
      expect(res.body?.result?.isError).toBe(true);
      const err = JSON.parse(res.body?.result?.content?.[0]?.text ?? "{}");
      expect(err.error).toBe("not_found");
      expect(err.status).toBe(404);
    });

    it("Test 3: fails cleanly on OAuth consent revocation without leaking credentials or tokens", async () => {
      const userId = await createTestUserWithConsent(["projects:read"]);
      const token = signMcpToken({ sub: userId, scope: "projects:read" });

      // Succeeds while consent is present
      const okRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "list_projects",
        arguments: {},
      });
      expect(okRes.status).toBe(200);
      expect(okRes.body?.result?.isError).not.toBe(true);

      // Revoke consent in shadowapi_test
      await connection.db
        .delete(oauthConsent)
        .where(
          and(
            eq(oauthConsent.userId, userId),
            eq(oauthConsent.clientId, publicClientId),
          ),
        );

      // Next call fails token exchange cleanly
      const revokedRes = await callMcp(baseMcpUrl, token, "tools/call", {
        name: "list_projects",
        arguments: {},
      });
      expect(revokedRes.status).toBe(200);
      expect(revokedRes.body?.result?.isError).toBe(true);
      const rawText = revokedRes.body?.result?.content?.[0]?.text ?? "";
      expect(rawText).not.toContain(token);
      expect(rawText).not.toContain(serviceClientSecret);
      expect(JSON.parse(rawText)).toMatchObject({
        error: "unauthorized",
        status: 400,
      });
    });

    it("Test 4: rejects expired or invalid MCP tokens with 401 without calling tools or token exchange", async () => {
      const userId = await createTestUserWithConsent(["projects:read"]);
      const expiredToken = signMcpToken({
        sub: userId,
        scope: "projects:read",
        expOffsetSeconds: -120,
      });
      const rogueToken = signMcpToken({
        sub: userId,
        scope: "projects:read",
        key: roguePrivateKey,
      });

      const countBefore = tokenEndpointRequestCount;

      for (const badToken of [expiredToken, rogueToken]) {
        const res = await callMcp(baseMcpUrl, badToken, "tools/call", {
          name: "list_projects",
          arguments: {},
        });
        expect(res.status).toBe(401);
        expect(res.headers.get("www-authenticate")).toContain(
          'error="invalid_token"',
        );
      }

      expect(tokenEndpointRequestCount).toBe(countBefore);
    });
  },
);

describeWithDatabase(
  "MCP End-to-End Integration with Path-Specific MCP_RESOURCE_URL (/mcp)",
  () => {
    let connection: DatabaseConnection;
    let apiServer: Server;
    let mcpServer: Server;
    let baseApiUrl: string;
    let baseMcpUrl: string;

    const runId = randomUUID();
    const baseUrl = "http://localhost:3000";
    const frontendUrl = "https://app.test.example.com";
    const originResourceUrl = `https://mcp-e2e-path-${runId}.example.com`;
    const mcpResourceUrl = `${originResourceUrl}/mcp`;
    const apiResourceUrl = `https://api-e2e-path-${runId}.example.com`;
    const serviceClientId = `mcp-e2e-path-svc-${runId}`;
    const serviceClientSecret = `e2e-path+sec%ret&val=ue-${runId}-32b!`;
    const publicClientId = `cimd-e2e-path-${runId}`;

    const authConfig: AuthConfig = {
      baseUrl,
      secret: "test-mcp-e2e-path-integration-secret-at-least-32-bytes!",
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

    function signTokenForAudience(params: {
      sub: string;
      aud: string;
      scope: string;
    }): string {
      const now = Math.floor(Date.now() / 1000);
      const header = { alg: "EdDSA", typ: "at+jwt", kid: jwkId };
      const payload = {
        iss: baseUrl,
        aud: params.aud,
        sub: params.sub,
        azp: publicClientId,
        client_id: publicClientId,
        scope: params.scope,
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
        name: "E2E Path CIMD Client",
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

      apiServer = http.createServer(app);
      await new Promise<void>((resolve) => {
        apiServer.listen(0, "127.0.0.1", resolve);
      });
      const apiPort = (apiServer.address() as AddressInfo).port;
      baseApiUrl = `http://127.0.0.1:${apiPort}`;

      const mcpConfig: McpConfig = {
        nodeEnv: "test",
        port: 0,
        logLevel: "info",
        mcpResourceUrl,
        apiBaseUrl: baseApiUrl,
        apiResourceUrl,
        oauthIssuerUrl: baseUrl,
        oauthJwksUrl: `${baseApiUrl}/api/auth/jwks`,
        oauthTokenEndpoint: `${baseApiUrl}/api/auth/oauth2/token`,
        serviceClient: {
          clientId: serviceClientId,
          clientSecret: serviceClientSecret,
        },
      };

      mcpServer = await startMcpServer(mcpConfig, { host: "127.0.0.1" });
      const mcpPort = (mcpServer.address() as AddressInfo).port;
      baseMcpUrl = `http://127.0.0.1:${mcpPort}`;
    });

    afterAll(async () => {
      if (mcpServer) {
        await shutdownMcpServer(mcpServer, { timeoutMs: 500 });
      }
      if (apiServer) {
        await new Promise<void>((resolve) => {
          apiServer.close(() => resolve());
          apiServer.closeAllConnections();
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

    it("supports /mcp resource metadata discovery, WWW-Authenticate, exact aud rejection, and RFC 8693 token exchange", async () => {
      for (const metadataPath of [
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-protected-resource/mcp",
      ]) {
        const metaRes = await fetch(`${baseMcpUrl}${metadataPath}`);
        expect(metaRes.status).toBe(200);
        expect(await metaRes.json()).toMatchObject({
          resource: mcpResourceUrl,
        });
      }

      const unauthRes = await fetch(`${baseMcpUrl}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get("www-authenticate")).toContain(
        `resource_metadata="${originResourceUrl}/.well-known/oauth-protected-resource/mcp"`,
      );

      const [createdUser] = await connection.db
        .insert(user)
        .values({
          name: "E2E Path MCP User",
          email: `e2e-path-${randomUUID()}@example.com`,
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

      const originOnlyToken = signTokenForAudience({
        sub: createdUser.id,
        aud: originResourceUrl,
        scope: "projects:read",
      });
      const rejectedRes = await callMcp(
        baseMcpUrl,
        originOnlyToken,
        "tools/call",
        { name: "list_projects", arguments: {} },
      );
      expect(rejectedRes.status).toBe(401);

      const validToken = signTokenForAudience({
        sub: createdUser.id,
        aud: mcpResourceUrl,
        scope: "projects:read",
      });
      const okRes = await callMcp(baseMcpUrl, validToken, "tools/call", {
        name: "list_projects",
        arguments: {},
      });
      expect(okRes.status).toBe(200);
      expect(okRes.body?.result?.isError).not.toBe(true);
      const parsed = JSON.parse(okRes.body?.result?.content?.[0]?.text ?? "{}");
      expect(parsed).toMatchObject({ projects: [] });
    });
  },
);
