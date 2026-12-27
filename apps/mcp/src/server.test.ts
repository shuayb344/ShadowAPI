import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MCP_PROTECTED_RESOURCE_METADATA_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
} from "./auth/metadata.js";
import { SHADOWAPI_OAUTH_SCOPES } from "./auth/scopes.js";
import type { McpConfig } from "./config.js";
import {
  createMcpApp,
  MCP_ENDPOINT_PATH,
  MCP_SERVICE_NAME,
  shutdownMcpServer,
  startMcpServer,
} from "./server.js";

const ISSUER = "https://api.shadowapi.com";
const MCP_RESOURCE = "https://mcp.shadowapi.com";
const USER_UUID = "11111111-2222-4333-8444-555555555555";
const CLIENT_ID = "https://client.example.com/oauth-client.json";

const EXPECTED_MCP_TOOL_NAMES = [
  "list_projects",
  "create_project",
  "get_project_usage",
  "list_endpoints",
  "create_endpoint",
  "update_endpoint",
  "list_routes",
  "create_route",
  "update_route",
  "list_scenarios",
  "get_scenario",
  "create_scenario",
  "update_scenario",
  "get_request_history",
] as const;

interface TestKeyPair {
  kid: string;
  privateKey: CryptoKey;
  publicJwk: JWK;
}

async function createEd25519KeyPair(kid: string): Promise<TestKeyPair> {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", {
    crv: "Ed25519",
  });
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = kid;
  publicJwk.alg = "EdDSA";
  publicJwk.use = "sig";
  return { kid, privateKey, publicJwk };
}

function buildValidClaims(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    sub: USER_UUID,
    azp: CLIENT_ID,
    client_id: CLIENT_ID,
    iss: ISSUER,
    aud: MCP_RESOURCE,
    scope: "projects:read endpoints:write",
    jti: "jti-1234567890",
    iat: now,
    exp: now + 600,
    sid: "session-abc",
    ...overrides,
  };
}

async function signTestJwt(
  keyPair: TestKeyPair,
  claims: Record<string, unknown>,
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({
      alg: "EdDSA",
      typ: "at+jwt",
      kid: keyPair.kid,
    })
    .sign(keyPair.privateKey);
}

function createTestConfig(overrides: Partial<McpConfig> = {}): McpConfig {
  return {
    nodeEnv: "test",
    port: 0,
    logLevel: "info",
    mcpResourceUrl: MCP_RESOURCE,
    apiBaseUrl: "http://127.0.0.1:3001",
    apiResourceUrl: "http://127.0.0.1:3001",
    oauthIssuerUrl: ISSUER,
    oauthJwksUrl: "http://127.0.0.1:3001/api/auth/jwks",
    oauthTokenEndpoint: "http://127.0.0.1:3001/api/auth/oauth2/token",
    serviceClient: {
      clientId: "shadowapi-mcp-service",
      clientSecret: "test-secret-that-must-never-leak-0123456789",
    },
    ...overrides,
  };
}

function getServerUrl(server: Server): string {
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

async function parseMcpResponseBody(response: Response): Promise<unknown> {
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

describe("MCP HTTP server", () => {
  const serversToClean = new Set<Server>();

  let primaryKey: TestKeyPair;
  let rogueKey: TestKeyPair;
  let jwksServer: Server;
  let jwksUrl: string;
  let jwksResponseMode: "ok" | "error_500" = "ok";

  beforeAll(async () => {
    primaryKey = await createEd25519KeyPair("key-1");
    rogueKey = await createEd25519KeyPair("key-1");

    jwksServer = http.createServer((_req, res) => {
      if (jwksResponseMode === "error_500") {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "server_error" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: [primaryKey.publicJwk] }));
    });

    await new Promise<void>((resolve) => {
      jwksServer.listen(0, "127.0.0.1", resolve);
    });
    const port = (jwksServer.address() as AddressInfo).port;
    jwksUrl = `http://127.0.0.1:${port}/api/auth/jwks`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      jwksServer.close(() => resolve());
      jwksServer.closeAllConnections();
    });
  });

  beforeEach(() => {
    jwksResponseMode = "ok";
  });

  afterEach(async () => {
    for (const server of serversToClean) {
      await shutdownMcpServer(server, { timeoutMs: 250 });
    }
    serversToClean.clear();
  });

  describe("HTTP routes and app factory", () => {
    it("createMcpApp builds an Express app without listening", () => {
      const app = createMcpApp(createTestConfig({ port: 3999 }));
      expect(typeof app).toBe("function");
      expect(typeof app.get).toBe("function");
    });

    it("GET /health returns HTTP 200 with stable JSON and no secrets or config", async () => {
      const config = createTestConfig();
      const server = await startMcpServer(config, { host: "127.0.0.1" });
      serversToClean.add(server);

      const response = await fetch(`${getServerUrl(server)}/health`);
      const text = await response.text();
      const body = JSON.parse(text) as unknown;

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(body).toEqual({
        status: "ok",
        service: MCP_SERVICE_NAME,
      });
      expect(text).not.toContain(config.serviceClient!.clientSecret);
      expect(text).not.toContain(config.serviceClient!.clientId);
      expect(text).not.toContain(config.mcpResourceUrl);
      expect(text).not.toContain(config.oauthJwksUrl);
    });

    it("serves RFC 9728 protected-resource metadata publicly and supports CORS preflight", async () => {
      const server = await startMcpServer(createTestConfig(), {
        host: "127.0.0.1",
      });
      serversToClean.add(server);

      const getRes = await fetch(
        `${getServerUrl(server)}${PROTECTED_RESOURCE_METADATA_PATH}`,
      );
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get("content-type")).toContain("application/json");
      expect(await getRes.json()).toEqual({
        resource: MCP_RESOURCE,
        authorization_servers: [ISSUER],
        scopes_supported: [...SHADOWAPI_OAUTH_SCOPES],
        bearer_methods_supported: ["header"],
      });

      const optionsRes = await fetch(
        `${getServerUrl(server)}${PROTECTED_RESOURCE_METADATA_PATH}`,
        {
          method: "OPTIONS",
          headers: { Origin: "https://claude.ai" },
        },
      );
      expect(optionsRes.status).toBe(204);
      expect(optionsRes.headers.get("access-control-allow-origin")).toBe("*");
      expect(
        optionsRes.headers.get("access-control-allow-credentials"),
      ).toBeNull();
    });

    it("unknown routes return HTTP 404 JSON", async () => {
      const server = await startMcpServer(createTestConfig(), {
        host: "127.0.0.1",
      });
      serversToClean.add(server);

      const response = await fetch(`${getServerUrl(server)}/unknown-route`);
      const body = (await response.json()) as unknown;

      expect(response.status).toBe(404);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(body).toEqual({ error: "not_found" });
    });
  });

  describe("MCP authentication and Streamable HTTP transport", () => {
    it("rejects missing, malformed, invalid-signature, wrong-audience, and expired tokens with 401 and WWW-Authenticate", async () => {
      let toolCalled = false;
      const server = await startMcpServer(
        createTestConfig({ oauthJwksUrl: jwksUrl }),
        {
          host: "127.0.0.1",
          createMcpServer: () => {
            const mcp = new McpServer({ name: MCP_SERVICE_NAME, version: "0.0.0" });
            mcp.registerTool("probe", {}, async () => {
              toolCalled = true;
              return { content: [{ type: "text", text: "ok" }] };
            });
            return mcp;
          },
        },
      );
      serversToClean.add(server);

      const url = `${getServerUrl(server)}${MCP_ENDPOINT_PATH}`;
      const invalidSigToken = await signTestJwt(rogueKey, buildValidClaims());
      const wrongAudToken = await signTestJwt(
        primaryKey,
        buildValidClaims({ aud: "https://api.shadowapi.com" }),
      );
      const now = Math.floor(Date.now() / 1000);
      const expiredToken = await signTestJwt(
        primaryKey,
        buildValidClaims({ iat: now - 300, exp: now - 60 }),
      );

      const cases: Array<{ headers: Record<string, string> }> = [
        { headers: {} },
        { headers: { Authorization: "Basic abc" } },
        { headers: { Authorization: "Bearer not-a-jwt" } },
        { headers: { Authorization: `Bearer ${invalidSigToken}` } },
        { headers: { Authorization: `Bearer ${wrongAudToken}` } },
        { headers: { Authorization: `Bearer ${expiredToken}` } },
      ];

      for (const testCase of cases) {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
            ...testCase.headers,
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "probe", arguments: {} },
          }),
        });

        expect(res.status).toBe(401);
        const wwwAuth = res.headers.get("www-authenticate");
        expect(wwwAuth).toContain('error="invalid_token"');
        expect(wwwAuth).toContain(
          `resource_metadata="${MCP_RESOURCE}${PROTECTED_RESOURCE_METADATA_PATH}"`,
        );
      }

      expect(toolCalled).toBe(false);
    });

    it("routes valid authenticated requests to StreamableHTTPServerTransport and preserves AuthInfo", async () => {
      let observedAuthInfo: unknown;
      const server = await startMcpServer(
        createTestConfig({ oauthJwksUrl: jwksUrl }),
        {
          host: "127.0.0.1",
          createMcpServer: () => {
            const mcp = new McpServer({ name: MCP_SERVICE_NAME, version: "0.0.0" });
            mcp.registerTool("whoami", {}, async (extra) => {
              observedAuthInfo = extra.authInfo;
              return { content: [{ type: "text", text: "ok" }] };
            });
            return mcp;
          },
        },
      );
      serversToClean.add(server);

      const claims = buildValidClaims();
      const token = await signTestJwt(primaryKey, claims);
      const url = `${getServerUrl(server)}${MCP_ENDPOINT_PATH}`;

      // 1. Initialize handshake reaches McpServer through stateless transport.
      const initRes = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" },
          },
        }),
      });
      expect(initRes.status).toBe(200);
      const initJson = (await parseMcpResponseBody(initRes)) as {
        result?: { serverInfo?: { name?: string } };
      };
      expect(initJson.result?.serverInfo?.name).toBe(MCP_SERVICE_NAME);

      // 2. Subsequent stateless tool call preserves full verified AuthInfo.
      const callRes = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "whoami", arguments: {} },
        }),
      });
      expect(callRes.status).toBe(200);
      expect(observedAuthInfo).toEqual({
        token,
        clientId: CLIENT_ID,
        scopes: ["projects:read", "endpoints:write"],
        expiresAt: claims.exp,
        resource: new URL(MCP_RESOURCE),
        extra: {
          sub: USER_UUID,
          jti: "jti-1234567890",
          sid: "session-abc",
        },
      });
    });

    it("supports the official MCP SDK client for initialize and tools/list discovery", async () => {
      const server = await startMcpServer(
        createTestConfig({ oauthJwksUrl: jwksUrl }),
        { host: "127.0.0.1" },
      );
      serversToClean.add(server);

      const token = await signTestJwt(
        primaryKey,
        buildValidClaims({ scope: SHADOWAPI_OAUTH_SCOPES.join(" ") }),
      );
      const transport = new StreamableHTTPClientTransport(
        new URL(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`),
        {
          requestInit: {
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      );
      const client = new Client({
        name: "sdk-compat-test-client",
        version: "1.0.0",
      });

      try {
        await client.connect(transport);

        const listed = await client.listTools();
        expect(listed.tools.map((tool) => tool.name).sort()).toEqual(
          [...EXPECTED_MCP_TOOL_NAMES].sort(),
        );
        for (const tool of listed.tools) {
          expect(tool.description).toBeTruthy();
          expect(tool.inputSchema).toBeDefined();
        }
      } finally {
        await client.close();
      }
    });

    it("returns HTTP 503 when JWKS is unavailable without leaking JWKS URL or internals", async () => {
      jwksResponseMode = "error_500";
      const server = await startMcpServer(
        createTestConfig({ oauthJwksUrl: jwksUrl }),
        { host: "127.0.0.1" },
      );
      serversToClean.add(server);

      const token = await signTestJwt(primaryKey, buildValidClaims());
      const res = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      });

      const bodyText = await res.text();
      expect(res.status).toBe(503);
      expect(bodyText).not.toContain(jwksUrl);
      expect(bodyText).not.toContain(token);
      expect(JSON.parse(bodyText)).toEqual({
        error: "server_error",
        error_description: "Authentication service temporarily unavailable",
      });
    });

    it("returns a safe HTTP 500 on unexpected internal verifier failures", async () => {
      const server = await startMcpServer(createTestConfig(), {
        host: "127.0.0.1",
        verifier: {
          async verifyAccessToken() {
            throw new Error("secret-internal-database-stack-trace");
          },
        },
      });
      serversToClean.add(server);

      const res = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          Authorization: "Bearer any-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      });

      const bodyText = await res.text();
      expect(res.status).toBe(500);
      expect(bodyText).not.toContain("secret-internal-database-stack-trace");
      expect(JSON.parse(bodyText)).toEqual({
        error: "server_error",
        error_description: "Internal Server Error",
      });
    });
  });

  describe("startup lifecycle", () => {
    it("starts listening on the configured port and can be closed", async () => {
      const server = await startMcpServer(createTestConfig({ port: 0 }), {
        host: "127.0.0.1",
      });
      serversToClean.add(server);

      expect(server.listening).toBe(true);
      const address = server.address() as AddressInfo;
      expect(address.port).toBeGreaterThan(0);

      await shutdownMcpServer(server);
      expect(server.listening).toBe(false);
    });

    it("rejects when listening fails (e.g., port already in use)", async () => {
      const blocker = await startMcpServer(createTestConfig({ port: 0 }), {
        host: "127.0.0.1",
      });
      serversToClean.add(blocker);

      const occupiedPort = (blocker.address() as AddressInfo).port;
      await expect(
        startMcpServer(createTestConfig({ port: occupiedPort }), {
          host: "127.0.0.1",
        }),
      ).rejects.toThrow();
    });
  });

  describe("graceful shutdown", () => {
    it("allows an in-flight request to complete before closing without hitting timeout", async () => {
      let releaseRequest!: () => void;
      const requestReleased = new Promise<void>((resolve) => {
        releaseRequest = resolve;
      });
      let markEntered!: () => void;
      const requestEntered = new Promise<void>((resolve) => {
        markEntered = resolve;
      });

      const app = createMcpApp(createTestConfig());
      const gatedServer = http.createServer((req, res) => {
        if (req.url === "/slow") {
          markEntered();
          void requestReleased.then(() => {
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          });
          return;
        }
        app(req, res);
      });
      serversToClean.add(gatedServer);

      await new Promise<void>((resolve) => {
        gatedServer.listen(0, "127.0.0.1", resolve);
      });

      const closeAllSpy = vi.spyOn(gatedServer, "closeAllConnections");
      const responsePromise = fetch(`${getServerUrl(gatedServer)}/slow`);
      await requestEntered;

      const startedAt = Date.now();
      const timeoutMs = 2_000;
      const shutdownPromise = shutdownMcpServer(gatedServer, { timeoutMs });

      // Release the in-flight request while shutdown is waiting.
      releaseRequest();

      const response = await responsePromise;
      expect(response.status).toBe(200);
      await expect(shutdownPromise).resolves.toBeUndefined();

      const elapsedMs = Date.now() - startedAt;
      expect(elapsedMs).toBeLessThan(1500);
      expect(closeAllSpy).not.toHaveBeenCalled();
      expect(gatedServer.listening).toBe(false);
    });

    it("is idempotent across repeated shutdown calls and handles already-closed servers", async () => {
      const server = await startMcpServer(createTestConfig(), {
        host: "127.0.0.1",
      });
      serversToClean.add(server);

      const first = shutdownMcpServer(server);
      const second = shutdownMcpServer(server);
      await expect(Promise.all([first, second])).resolves.toEqual([
        undefined,
        undefined,
      ]);
      expect(server.listening).toBe(false);

      // Calling shutdown again after server is already closed succeeds cleanly.
      await expect(shutdownMcpServer(server)).resolves.toBeUndefined();
    });

    it("terminates remaining stuck connections on timeout and resolves only after server close", async () => {
      let resolveEntered!: () => void;
      const entered = new Promise<void>((resolve) => {
        resolveEntered = resolve;
      });
      let resolveServerSocketClosed!: () => void;
      const serverSocketClosed = new Promise<void>((resolve) => {
        resolveServerSocketClosed = resolve;
      });

      const stuckServer = http.createServer((req, res) => {
        req.socket.once("close", () => {
          resolveServerSocketClosed();
        });
        resolveEntered();
        // Intentionally keep the response open without ending it.
        void res;
      });
      serversToClean.add(stuckServer);

      let serverClosedEmitted = false;
      stuckServer.once("close", () => {
        serverClosedEmitted = true;
      });
      const closeAllSpy = vi.spyOn(stuckServer, "closeAllConnections");

      await new Promise<void>((resolve) => {
        stuckServer.listen(0, "127.0.0.1", resolve);
      });

      const port = (stuckServer.address() as AddressInfo).port;
      const clientReq = http.get(`http://127.0.0.1:${port}/hang`);
      const clientErrorHandled = new Promise<void>((resolve) => {
        clientReq.on("error", () => resolve());
        clientReq.on("close", () => resolve());
      });

      await entered;
      await expect(
        shutdownMcpServer(stuckServer, { timeoutMs: 50 }),
      ).resolves.toBeUndefined();

      expect(serverClosedEmitted).toBe(true);
      expect(closeAllSpy).toHaveBeenCalledTimes(1);
      await Promise.all([clientErrorHandled, serverSocketClosed]);

      expect(stuckServer.listening).toBe(false);
    });
  });

  describe("production HTTP hardening", () => {
    it("configures explicit Node HTTP server timeouts on startMcpServer", async () => {
      const config = createTestConfig({ oauthJwksUrl: jwksUrl });
      const server = await startMcpServer(config, { host: "127.0.0.1" });
      serversToClean.add(server);

      expect(server.headersTimeout).toBe(10_000);
      expect(server.requestTimeout).toBe(30_000);
      expect(server.keepAliveTimeout).toBe(5_000);
    });

    it("rejects unauthenticated oversized POST /mcp with 401 before body parsing, and rejects authenticated oversized POST /mcp with 413", async () => {
      const config = createTestConfig({
        oauthJwksUrl: jwksUrl,
        maxBodyBytes: 1_024,
      });
      const server = await startMcpServer(config, { host: "127.0.0.1" });
      serversToClean.add(server);

      const largeBody = JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: { padding: "x".repeat(2_048) },
      });

      const unauthRes = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: largeBody,
      });
      expect(unauthRes.status).toBe(401);

      const token = await signTestJwt(primaryKey, buildValidClaims());
      const authRes = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: largeBody,
      });
      expect(authRes.status).toBe(413);
    });

    it("enforces separate pre-auth IP rate limits on /mcp and metadata while exempting /health", async () => {
      const config = createTestConfig({
        oauthJwksUrl: jwksUrl,
        trustProxyHops: 1,
      });
      const server = await startMcpServer(config, {
        host: "127.0.0.1",
        ipRateLimit: { windowMs: 60_000, maxRequests: 2 },
      });
      serversToClean.add(server);
      const baseUrl = getServerUrl(server);

      for (let i = 0; i < 2; i += 1) {
        const res = await fetch(`${baseUrl}${MCP_ENDPOINT_PATH}`, {
          method: "POST",
          headers: { "x-forwarded-for": "198.51.100.50" },
        });
        expect(res.status).toBe(401);
        expect(res.headers.get("ratelimit-limit")).toBe("2");
      }

      const limitedMcp = await fetch(`${baseUrl}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.50" },
      });
      expect(limitedMcp.status).toBe(429);
      expect(limitedMcp.headers.get("retry-after")).toBeTruthy();

      // Metadata bucket is independent from /mcp bucket for the same IP
      const metadataRes = await fetch(`${baseUrl}${PROTECTED_RESOURCE_METADATA_PATH}`, {
        headers: { "x-forwarded-for": "198.51.100.50" },
      });
      expect(metadataRes.status).toBe(200);

      // Health endpoint is exempt from rate limiting
      for (let i = 0; i < 5; i += 1) {
        const healthRes = await fetch(`${baseUrl}/health`, {
          headers: { "x-forwarded-for": "198.51.100.50" },
        });
        expect(healthRes.status).toBe(200);
      }
    });

    it("enforces post-auth per-user rate limit keyed by verified sub", async () => {
      const config = createTestConfig({ oauthJwksUrl: jwksUrl });
      const server = await startMcpServer(config, {
        host: "127.0.0.1",
        ipRateLimit: { enabled: false },
        userRateLimit: { windowMs: 60_000, maxRequests: 1 },
      });
      serversToClean.add(server);

      const user1Token = await signTestJwt(primaryKey, buildValidClaims());
      const user2Token = await signTestJwt(
        primaryKey,
        buildValidClaims({ sub: "22222222-2222-4333-8444-555555555555" }),
      );

      const first = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${user1Token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(first.status).toBe(200);

      const second = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${user1Token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
      });
      expect(second.status).toBe(429);

      const otherUser = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${user2Token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
      });
      expect(otherUser.status).toBe(200);
    });

    it("propagates inbound X-Request-Id through tool execution to token exchange and REST API calls", async () => {
      const seenTokenExchangeRequestIds: string[] = [];
      const seenApiRequestIds: string[] = [];

      const mockApiServer = http.createServer((req, res) => {
        const reqId = req.headers["x-request-id"];
        if (req.url === "/api/auth/oauth2/token") {
          seenTokenExchangeRequestIds.push(String(reqId));
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              access_token: "delegated-api-jwt",
              token_type: "Bearer",
              expires_in: 60,
              scope: "projects:read",
            }),
          );
          return;
        }
        seenApiRequestIds.push(String(reqId));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            projects: [],
            pagination: { limit: 25, offset: 0, total: 0, hasMore: false },
          }),
        );
      });
      serversToClean.add(mockApiServer);
      await new Promise<void>((resolve) => {
        mockApiServer.listen(0, "127.0.0.1", resolve);
      });
      const apiPort = (mockApiServer.address() as AddressInfo).port;

      const config = createTestConfig({
        oauthJwksUrl: jwksUrl,
        apiBaseUrl: `http://127.0.0.1:${apiPort}`,
        oauthTokenEndpoint: `http://127.0.0.1:${apiPort}/api/auth/oauth2/token`,
      });
      const server = await startMcpServer(config, { host: "127.0.0.1" });
      serversToClean.add(server);

      const token = await signTestJwt(primaryKey, buildValidClaims());
      const res = await fetch(`${getServerUrl(server)}${MCP_ENDPOINT_PATH}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "x-request-id": "corr-id-end-to-end-99",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_projects", arguments: {} },
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("x-request-id")).toBe("corr-id-end-to-end-99");
      await parseMcpResponseBody(res);
      expect(seenTokenExchangeRequestIds).toEqual(["corr-id-end-to-end-99"]);
      expect(seenApiRequestIds).toEqual(["corr-id-end-to-end-99"]);
    });

    it("supports path-scoped MCP_RESOURCE_URL for WWW-Authenticate, exact aud matching, and both metadata endpoints with rate limiting", async () => {
      const pathScopedResource = `${MCP_RESOURCE}/mcp`;
      const server = await startMcpServer(
        createTestConfig({
          mcpResourceUrl: pathScopedResource,
          oauthJwksUrl: jwksUrl,
          ipRateLimit: { windowMs: 60_000, maxRequests: 2 },
        }),
        {
          host: "127.0.0.1",
          createMcpServer: () => {
            const mcp = new McpServer({ name: MCP_SERVICE_NAME, version: "0.0.0" });
            mcp.registerTool("ping", {}, async () => ({
              content: [{ type: "text", text: "pong" }],
            }));
            return mcp;
          },
        },
      );
      serversToClean.add(server);

      const baseUrl = getServerUrl(server);
      const mcpUrl = `${baseUrl}${MCP_ENDPOINT_PATH}`;

      // Origin-only audience token must be rejected when resource includes /mcp
      const originOnlyAudToken = await signTestJwt(
        primaryKey,
        buildValidClaims({ aud: MCP_RESOURCE }),
      );
      const unauthRes = await fetch(mcpUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${originOnlyAudToken}`,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.headers.get("www-authenticate")).toContain(
        `resource_metadata="${MCP_RESOURCE}${MCP_PROTECTED_RESOURCE_METADATA_PATH}"`,
      );

      // Exact path-scoped audience token must succeed
      const exactAudToken = await signTestJwt(
        primaryKey,
        buildValidClaims({ aud: pathScopedResource }),
      );
      const authRes = await fetch(mcpUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${exactAudToken}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "ping", arguments: {} },
        }),
      });
      expect(authRes.status).toBe(200);

      // Both metadata endpoints return the exact path-scoped resource and share metadataIpLimiter
      const rootMetaRes = await fetch(`${baseUrl}${PROTECTED_RESOURCE_METADATA_PATH}`);
      expect(rootMetaRes.status).toBe(200);
      expect(await rootMetaRes.json()).toMatchObject({ resource: pathScopedResource });

      const mcpMetaRes = await fetch(`${baseUrl}${MCP_PROTECTED_RESOURCE_METADATA_PATH}`);
      expect(mcpMetaRes.status).toBe(200);
      expect(await mcpMetaRes.json()).toMatchObject({ resource: pathScopedResource });

      const rateLimitedRes = await fetch(`${baseUrl}${MCP_PROTECTED_RESOURCE_METADATA_PATH}`);
      expect(rateLimitedRes.status).toBe(429);
    });
  });
});
