import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildProtectedResourceMetadata,
  createProtectedResourceMetadataRouter,
  MCP_PROTECTED_RESOURCE_METADATA_PATH,
  PROTECTED_RESOURCE_METADATA_PATH,
} from "./metadata.js";
import { SHADOWAPI_OAUTH_SCOPES } from "./scopes.js";

describe("OAuth Protected Resource Metadata", () => {
  const servers: Server[] = [];

  afterEach(async () => {
    for (const server of servers.splice(0)) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  });

  async function startMetadataServer(
    mcpResourceUrl = "https://mcp.shadowapi.com",
  ) {
    const app = express();
    app.use(
      createProtectedResourceMetadataRouter({
        mcpResourceUrl,
        oauthIssuerUrl: "https://api.shadowapi.com",
      }),
    );

    const server = http.createServer(app);
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const port = (server.address() as AddressInfo).port;
    return `http://127.0.0.1:${port}`;
  }

  it("builds RFC 9728 metadata with only approved scopes and bearer header method", () => {
    const metadata = buildProtectedResourceMetadata({
      mcpResourceUrl: "https://mcp.shadowapi.com",
      oauthIssuerUrl: "https://api.shadowapi.com",
    });

    expect(metadata).toEqual({
      resource: "https://mcp.shadowapi.com",
      authorization_servers: ["https://api.shadowapi.com"],
      scopes_supported: [...SHADOWAPI_OAUTH_SCOPES],
      bearer_methods_supported: ["header"],
    });
    expect(metadata.scopes_supported).not.toContain("openid");
    expect(metadata.scopes_supported).not.toContain("offline_access");
  });

  it("serves GET /.well-known/oauth-protected-resource publicly without auth or credentialed CORS", async () => {
    const baseUrl = await startMetadataServer();
    const response = await fetch(`${baseUrl}${PROTECTED_RESOURCE_METADATA_PATH}`);
    const body = (await response.json()) as unknown;

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(body).toEqual({
      resource: "https://mcp.shadowapi.com",
      authorization_servers: ["https://api.shadowapi.com"],
      scopes_supported: [...SHADOWAPI_OAUTH_SCOPES],
      bearer_methods_supported: ["header"],
    });
  });

  it("supports OPTIONS preflight without authentication and rejects non-GET/OPTIONS methods", async () => {
    const baseUrl = await startMetadataServer();

    const optionsRes = await fetch(
      `${baseUrl}${PROTECTED_RESOURCE_METADATA_PATH}`,
      {
        method: "OPTIONS",
        headers: { Origin: "https://claude.ai" },
      },
    );
    expect(optionsRes.status).toBe(204);
    expect(optionsRes.headers.get("access-control-allow-origin")).toBe("*");
    expect(optionsRes.headers.get("access-control-allow-credentials")).toBeNull();

    const postRes = await fetch(`${baseUrl}${PROTECTED_RESOURCE_METADATA_PATH}`, {
      method: "POST",
    });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get("allow")).toBe("GET, OPTIONS");
  });

  it("serves GET on both /.well-known/oauth-protected-resource and /.well-known/oauth-protected-resource/mcp with the configured resource", async () => {
    const mcpResourceUrl = "https://mcp.shadowapi.com/mcp";
    const baseUrl = await startMetadataServer(mcpResourceUrl);

    for (const path of [
      PROTECTED_RESOURCE_METADATA_PATH,
      MCP_PROTECTED_RESOURCE_METADATA_PATH,
    ]) {
      const response = await fetch(`${baseUrl}${path}`);
      const body = (await response.json()) as unknown;

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("access-control-allow-credentials")).toBeNull();
      expect(body).toEqual({
        resource: mcpResourceUrl,
        authorization_servers: ["https://api.shadowapi.com"],
        scopes_supported: [...SHADOWAPI_OAUTH_SCOPES],
        bearer_methods_supported: ["header"],
      });

      const optionsRes = await fetch(`${baseUrl}${path}`, {
        method: "OPTIONS",
        headers: { Origin: "https://antigravity.google" },
      });
      expect(optionsRes.status).toBe(204);
      expect(optionsRes.headers.get("access-control-allow-origin")).toBe("*");
      expect(optionsRes.headers.get("access-control-allow-credentials")).toBeNull();
    }
  });

  it("does not expose an OAuth Authorization Server metadata endpoint", async () => {
    const baseUrl = await startMetadataServer();
    const response = await fetch(
      `${baseUrl}/.well-known/oauth-authorization-server`,
    );
    expect(response.status).toBe(404);
  });
});
