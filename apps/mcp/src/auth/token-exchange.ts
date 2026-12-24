import { z } from "zod";
import {
  normalizeApiHttpError,
  normalizeFetchFailure,
  parseRetryAfterSeconds,
  ShadowApiError,
} from "../api/errors.js";
import type { McpConfig } from "../config.js";
import { APPROVED_MCP_SCOPE_SET } from "./scopes.js";

export const RFC8693_TOKEN_EXCHANGE_GRANT_TYPE =
  "urn:ietf:params:oauth:grant-type:token-exchange";
export const RFC8693_ACCESS_TOKEN_TYPE =
  "urn:ietf:params:oauth:token-type:access_token";
export const DEFAULT_TOKEN_EXCHANGE_TIMEOUT_MS = 5_000;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

const tokenExchangeSuccessSchema = z.object({
  access_token: z
    .string()
    .min(1)
    .refine(
      // eslint-disable-next-line no-control-regex
      (val) => val === val.trim() && !/[\s\u0000-\u001f\u007f]/.test(val),
      { message: "Invalid access_token format" },
    ),
  token_type: z
    .string()
    .refine((val) => val.toLowerCase() === "bearer", {
      message: "Expected Bearer token_type",
    }),
  expires_in: z.number().int().min(1).max(60),
  scope: z.string().min(1),
});

const oauthErrorPayloadSchema = z.object({
  error: z.string().min(1),
  error_description: z.string().optional(),
});

export interface ExchangeMcpTokenParams {
  /** Original verified MCP access token (`extra.authInfo.token`). */
  subjectToken: string;
  /** Exact approved ShadowAPI OAuth scopes requested for the API call. */
  scopes: readonly string[];
  /** Optional correlation ID propagated as `X-Request-Id`. */
  requestId?: string;
}

export interface ExchangeMcpTokenOptions {
  /** Optional `fetch` override for unit testing. */
  fetchImpl?: typeof fetch;
  /** Request timeout in milliseconds (defaults to 5,000 ms). */
  timeoutMs?: number;
}

export interface DelegatedApiTokenResult {
  readonly accessToken: string;
  readonly tokenType: "Bearer";
  readonly expiresIn: number;
  readonly scopes: readonly string[];
}

function formUrlEncode(value: string): string {
  return new URLSearchParams({ v: value }).toString().slice("v=".length);
}

/**
 * Encodes an OAuth client ID and secret per RFC 6749 §2.3.1:
 * form-URL-encodes both components, joins with `:`, and Base64-encodes UTF-8.
 */
export function encodeBasicAuthCredentials(
  clientId: string,
  clientSecret: string,
): string {
  if (clientId.length === 0 || clientSecret.length === 0) {
    throw new ShadowApiError({
      code: "configuration_error",
      message: "Service client credentials must not be empty",
    });
  }

  const encodedPayload = `${formUrlEncode(clientId)}:${formUrlEncode(clientSecret)}`;
  const base64 = Buffer.from(encodedPayload, "utf8").toString("base64");
  return `Basic ${base64}`;
}

function validateRequestedScopes(scopes: readonly string[]): string[] {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new ShadowApiError({
      code: "bad_request",
      message: "At least one OAuth scope is required for token exchange",
    });
  }

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const scope of scopes) {
    if (!APPROVED_MCP_SCOPE_SET.has(scope)) {
      throw new ShadowApiError({
        code: "insufficient_scope",
        requiredScope: scope,
        message: `Unsupported OAuth scope: ${scope}`,
      });
    }
    if (!seen.has(scope)) {
      seen.add(scope);
      unique.push(scope);
    }
  }

  return unique;
}

function normalizeTokenExchangeHttpError(
  status: number,
  bodyText: string,
  retryAfterHeader: string | null,
  requestId: string | undefined,
): ShadowApiError {
  let parsedOAuthError: { error: string; error_description?: string } | null =
    null;
  try {
    const raw: unknown = JSON.parse(bodyText);
    const result = oauthErrorPayloadSchema.safeParse(raw);
    if (result.success) {
      parsedOAuthError = result.data;
    }
  } catch {
    parsedOAuthError = null;
  }

  if (status === 400 && parsedOAuthError) {
    const oauthError = parsedOAuthError.error;
    if (oauthError === "invalid_grant") {
      return new ShadowApiError({
        code: "unauthorized",
        status,
        requestId,
        oauthError,
        message: "MCP access token or user consent is invalid or expired",
      });
    }
    if (oauthError === "invalid_scope") {
      return new ShadowApiError({
        code: "insufficient_scope",
        status,
        requestId,
        oauthError,
        message: "Requested scope is not authorized",
      });
    }
    if (
      oauthError === "unauthorized_client" ||
      oauthError === "invalid_client"
    ) {
      return new ShadowApiError({
        code: "unauthorized",
        status,
        requestId,
        oauthError,
        message: "MCP service client authentication failed",
      });
    }
    return new ShadowApiError({
      code: "bad_request",
      status,
      requestId,
      oauthError,
      message: "Token exchange request was rejected",
    });
  }

  if (status === 401) {
    return new ShadowApiError({
      code: "unauthorized",
      status,
      requestId,
      oauthError: parsedOAuthError?.error,
      message: "MCP service client authentication failed",
    });
  }

  if (status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader);
    return new ShadowApiError({
      code: "rate_limited",
      status,
      retryAfterSeconds,
      requestId,
      oauthError: parsedOAuthError?.error,
      message:
        retryAfterSeconds !== undefined
          ? `Token exchange rate limit exceeded; retry after ${retryAfterSeconds}s`
          : "Token exchange rate limit exceeded",
    });
  }

  return normalizeApiHttpError({
    status,
    bodyText,
    retryAfter: retryAfterHeader,
    requestId,
  });
}

function resolveResponseRequestId(
  headerValue: string | null,
  fallbackRequestId: string | undefined,
): string | undefined {
  if (headerValue && REQUEST_ID_PATTERN.test(headerValue)) {
    return headerValue;
  }
  return fallbackRequestId;
}

/**
 * Exchanges a verified MCP access token for a short-lived (60s), audience-bound
 * ShadowAPI REST API access token using RFC 8693.
 *
 * No cross-request caching is performed.
 */
export async function exchangeMcpTokenForApiToken(
  params: ExchangeMcpTokenParams,
  config: Pick<
    McpConfig,
    "oauthTokenEndpoint" | "apiResourceUrl" | "serviceClient"
  >,
  options: ExchangeMcpTokenOptions = {},
): Promise<DelegatedApiTokenResult> {
  if (!config.serviceClient) {
    throw new ShadowApiError({
      code: "configuration_error",
      message: "MCP service client credentials are not configured",
    });
  }

  if (
    typeof params.subjectToken !== "string" ||
    params.subjectToken.length === 0 ||
    params.subjectToken !== params.subjectToken.trim()
  ) {
    throw new ShadowApiError({
      code: "unauthorized",
      message: "Missing or invalid MCP access token",
    });
  }

  const requestedScopes = validateRequestedScopes(params.scopes);
  const requestId =
    params.requestId && REQUEST_ID_PATTERN.test(params.requestId)
      ? params.requestId
      : undefined;

  const formBody = new URLSearchParams({
    grant_type: RFC8693_TOKEN_EXCHANGE_GRANT_TYPE,
    subject_token: params.subjectToken,
    subject_token_type: RFC8693_ACCESS_TOKEN_TYPE,
    resource: config.apiResourceUrl,
    scope: requestedScopes.join(" "),
  });

  const authorization = encodeBasicAuthCredentials(
    config.serviceClient.clientId,
    config.serviceClient.clientSecret,
  );

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TOKEN_EXCHANGE_TIMEOUT_MS;

  let response: Response;
  try {
    response = await fetchImpl(config.oauthTokenEndpoint, {
      method: "POST",
      headers: {
        Authorization: authorization,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        ...(requestId ? { "X-Request-Id": requestId } : {}),
      },
      body: formBody.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw normalizeFetchFailure(error, requestId);
  }

  const responseRequestId = resolveResponseRequestId(
    response.headers.get("x-request-id"),
    requestId,
  );

  let bodyText: string;
  try {
    bodyText = await response.text();
  } catch (error) {
    throw normalizeFetchFailure(error, responseRequestId);
  }

  if (!response.ok) {
    throw normalizeTokenExchangeHttpError(
      response.status,
      bodyText,
      response.headers.get("retry-after"),
      responseRequestId,
    );
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(bodyText);
  } catch {
    throw new ShadowApiError({
      code: "malformed_response",
      status: response.status,
      requestId: responseRequestId,
      message: "Token endpoint returned malformed JSON",
    });
  }

  const parsed = tokenExchangeSuccessSchema.safeParse(rawJson);
  if (!parsed.success) {
    throw new ShadowApiError({
      code: "malformed_response",
      status: response.status,
      requestId: responseRequestId,
      message: "Token endpoint returned an unexpected response payload",
    });
  }

  const rawScope = parsed.data.scope;
  if (rawScope !== rawScope.trim()) {
    throw new ShadowApiError({
      code: "malformed_response",
      status: response.status,
      requestId: responseRequestId,
      message: "Token endpoint returned malformed scopes",
    });
  }

  const requestedScopeSet = new Set(requestedScopes);
  const grantedScopes = rawScope.split(" ");
  if (
    grantedScopes.length === 0 ||
    grantedScopes.some(
      (s) => s.length === 0 || !requestedScopeSet.has(s),
    )
  ) {
    throw new ShadowApiError({
      code: "malformed_response",
      status: response.status,
      requestId: responseRequestId,
      message: "Token endpoint returned unrequested or malformed scopes",
    });
  }

  return {
    accessToken: parsed.data.access_token,
    tokenType: "Bearer",
    expiresIn: parsed.data.expires_in,
    scopes: grantedScopes,
  };
}
