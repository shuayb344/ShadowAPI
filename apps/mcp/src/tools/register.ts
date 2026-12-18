import { randomUUID } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import type { z } from "zod";
import { ShadowApiClient } from "../api/client.js";
import { ShadowApiError } from "../api/errors.js";
import type { SHADOWAPI_OAUTH_SCOPES } from "../auth/scopes.js";
import {
  exchangeMcpTokenForApiToken,
  type ExchangeMcpTokenOptions,
} from "../auth/token-exchange.js";
import type { McpConfig } from "../config.js";
import { getCurrentRequestId } from "../logging/request-context.js";

export type ShadowApiOAuthScope = (typeof SHADOWAPI_OAUTH_SCOPES)[number];

export interface ToolRuntimeDeps {
  readonly config: McpConfig;
  readonly apiClient: ShadowApiClient;
  readonly exchangeToken?: typeof exchangeMcpTokenForApiToken;
  readonly exchangeOptions?: ExchangeMcpTokenOptions;
}

export interface ToolExecutionContext {
  readonly apiClient: ShadowApiClient;
  readonly accessToken: string;
  readonly requestId: string;
}

export interface ShadowApiToolDefinition<TSchema extends z.ZodTypeAny> {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: TSchema;
  readonly requiredScope: ShadowApiOAuthScope;
  readonly annotations: ToolAnnotations;
  /** Optional semantic/confirmation validation run before scope/token exchange. */
  readonly validate?: (input: z.infer<TSchema>) => string | null;
  readonly execute: (
    input: z.infer<TSchema>,
    ctx: ToolExecutionContext,
  ) => Promise<unknown>;
}

function formatErrorResult(payload: {
  error: string;
  message: string;
  status?: number;
  retryAfterSeconds?: number;
  requiredScope?: string;
  requestId?: string;
}): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify(payload),
      },
    ],
  };
}

function toToolErrorResult(error: unknown): CallToolResult {
  if (error instanceof ShadowApiError) {
    return formatErrorResult({
      error: error.code,
      message: error.message,
      ...(error.status !== undefined ? { status: error.status } : {}),
      ...(error.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: error.retryAfterSeconds }
        : {}),
      ...(error.requiredScope !== undefined
        ? { requiredScope: error.requiredScope }
        : {}),
      ...(error.requestId !== undefined ? { requestId: error.requestId } : {}),
    });
  }

  return formatErrorResult({
    error: "internal_error",
    message: "An unexpected error occurred while executing the tool",
  });
}

/**
 * Registers a ShadowAPI MCP tool with consistent:
 * 1. Zod input validation & semantic/confirmation checks
 * 2. MCP `AuthInfo` & scope verification before token exchange
 * 3. Per-request RFC 8693 token exchange (no cross-request caching)
 * 4. Delegated REST API execution via `ShadowApiClient`
 * 5. Secret-safe error normalization
 */
export function registerShadowApiTool<TSchema extends z.ZodTypeAny>(
  server: McpServer,
  deps: ToolRuntimeDeps,
  definition: ShadowApiToolDefinition<TSchema>,
): void {
  const exchange = deps.exchangeToken ?? exchangeMcpTokenForApiToken;

  server.registerTool(
    definition.name,
    {
      description: definition.description,
      inputSchema: definition.inputSchema as unknown as Record<string, z.ZodTypeAny>,
      annotations: definition.annotations,
    },
    async (rawArgs: unknown, extra): Promise<CallToolResult> => {
      // 1. Validate input schema explicitly before touching auth/network.
      const parsed = definition.inputSchema.safeParse(rawArgs);
      if (!parsed.success) {
        const issueMessage =
          parsed.error.issues[0]?.message ?? "Invalid tool input";
        return formatErrorResult({
          error: "bad_request",
          message: issueMessage,
        });
      }

      if (definition.validate) {
        const validationError = definition.validate(parsed.data);
        if (validationError !== null) {
          return formatErrorResult({
            error: "bad_request",
            message: validationError,
          });
        }
      }

      // 2. Obtain authenticated MCP request context.
      const authInfo = extra.authInfo;
      if (!authInfo || typeof authInfo.token !== "string" || !authInfo.token) {
        return formatErrorResult({
          error: "unauthorized",
          message: "Authenticated MCP context is required",
        });
      }

      // 3. Enforce required MCP scope before performing token exchange.
      if (!authInfo.scopes.includes(definition.requiredScope)) {
        return formatErrorResult({
          error: "insufficient_scope",
          requiredScope: definition.requiredScope,
          message: `Missing required OAuth scope: ${definition.requiredScope}`,
        });
      }

      // 4. Exchange MCP token for a short-lived API token scoped to this operation.
      const requestId = getCurrentRequestId() ?? randomUUID();
      try {
        const delegated = await exchange(
          {
            subjectToken: authInfo.token,
            scopes: [definition.requiredScope],
            requestId,
          },
          deps.config,
          deps.exchangeOptions,
        );

        // 5. Execute REST API call using only the delegated API token.
        const result = await definition.execute(parsed.data, {
          apiClient: deps.apiClient,
          accessToken: delegated.accessToken,
          requestId,
        });

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(result),
            },
          ],
        };
      } catch (error) {
        return toToolErrorResult(error);
      }
    },
  );
}
