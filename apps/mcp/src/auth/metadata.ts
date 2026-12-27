import express, { type Request, type Response, type Router } from "express";
import type { McpConfig } from "../config.js";
import { SHADOWAPI_OAUTH_SCOPES } from "./scopes.js";

export const PROTECTED_RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource";
export const MCP_PROTECTED_RESOURCE_METADATA_PATH =
  "/.well-known/oauth-protected-resource/mcp";
export const PROTECTED_RESOURCE_METADATA_PATHS = [
  PROTECTED_RESOURCE_METADATA_PATH,
  MCP_PROTECTED_RESOURCE_METADATA_PATH,
] as const;

export interface ProtectedResourceMetadata {
  readonly resource: string;
  readonly authorization_servers: readonly string[];
  readonly scopes_supported: readonly string[];
  readonly bearer_methods_supported: readonly ["header"];
}

/**
 * Builds the RFC 9728 OAuth Protected Resource Metadata document for `apps/mcp`.
 */
export function buildProtectedResourceMetadata(
  config: Pick<McpConfig, "mcpResourceUrl" | "oauthIssuerUrl">,
): ProtectedResourceMetadata {
  return {
    resource: config.mcpResourceUrl,
    authorization_servers: [config.oauthIssuerUrl],
    scopes_supported: [...SHADOWAPI_OAUTH_SCOPES],
    bearer_methods_supported: ["header"],
  };
}

function applyPublicDiscoveryCorsHeaders(res: Response): void {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Accept, Content-Type");
}

/**
 * Creates an Express router serving `GET`/`OPTIONS /.well-known/oauth-protected-resource`
 * and `/.well-known/oauth-protected-resource/mcp` publicly without authentication
 * and without wildcard credentialed CORS.
 */
export function createProtectedResourceMetadataRouter(
  config: Pick<McpConfig, "mcpResourceUrl" | "oauthIssuerUrl">,
): Router {
  const router = express.Router();
  const metadata = buildProtectedResourceMetadata(config);

  router.all(
    [...PROTECTED_RESOURCE_METADATA_PATHS],
    (req: Request, res: Response) => {
      applyPublicDiscoveryCorsHeaders(res);

      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }

      if (req.method === "GET") {
        res.status(200).json(metadata);
        return;
      }

      res.setHeader("Allow", "GET, OPTIONS");
      res.status(405).json({ error: "method_not_allowed" });
    },
  );

  return router;
}
