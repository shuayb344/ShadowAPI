import { and, eq, isNull } from "drizzle-orm";
import { APIError, isAPIError } from "better-auth/api";
import type { OAuthProviderExtension } from "@better-auth/oauth-provider";

import type { Database } from "../db/client.js";
import { oauthConsent, user } from "../db/schema.js";
import {
  assertPositiveInteger,
  createFixedWindowStore,
} from "../rate-limit/rate-limit.middleware.js";
import {
  DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
  type RateLimitOptions,
} from "../rate-limit/rate-limit.types.js";
import {
  DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX,
  DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS,
  DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX,
  DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS,
} from "../server-config.js";
import { SHADOWAPI_OAUTH_SCOPES, type OAuthConfig } from "./config.js";
import { MCP_SERVICE_CLIENT_AUTH_METHOD } from "./service-client.js";

export const RFC8693_TOKEN_EXCHANGE_GRANT_TYPE =
  "urn:ietf:params:oauth:grant-type:token-exchange";
export const RFC8693_ACCESS_TOKEN_TYPE =
  "urn:ietf:params:oauth:token-type:access_token";

const APPROVED_SCOPE_SET = new Set<string>(SHADOWAPI_OAUTH_SCOPES);
const COMPACT_JWS_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OAUTH_SCOPE_TOKEN_REGEX = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

const ALLOWED_EXCHANGE_FORM_FIELDS = new Set<string>([
  "grant_type",
  "subject_token",
  "subject_token_type",
  "resource",
  "audience",
  "scope",
  "actor_token",
  "actor_token_type",
  "requested_token_type",
  "client_id",
]);

const REJECTED_DUPLICATE_FIELDS = [...ALLOWED_EXCHANGE_FORM_FIELDS] as const;

export interface CreateTokenExchangeExtensionOptions {
  db: Database;
  oauth: Pick<OAuthConfig, "mcpResourceUrl" | "apiResourceUrl">;
  issuer: string;
  /** Dedicated confidential MCP service client ID allowed to perform exchanges. */
  allowedClientId?: string;
  /** Optional Layer B (authenticated client) and Layer C (validated user) rate limits. */
  rateLimit?: {
    client?: RateLimitOptions;
    user?: RateLimitOptions;
  };
}

export interface ParsedTokenExchangeRequest {
  subjectToken: string;
  requestedScopes: string[];
  resource: string;
}

function oauthError(
  error:
    | "invalid_request"
    | "unsupported_grant_type"
    | "unsupported_token_type"
    | "invalid_target"
    | "invalid_grant"
    | "invalid_scope"
    | "unauthorized_client",
  description: string,
): APIError {
  return new APIError("BAD_REQUEST", {
    error,
    error_description: description,
  });
}

function parseSingleStringParam(
  body: Record<string, unknown>,
  field: string,
): string | undefined {
  const value = body[field];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw oauthError("invalid_request", `${field} must be a single string`);
  }
  return value;
}

async function validateRawFormParams(request: Request | undefined): Promise<void> {
  if (!request) {
    return;
  }
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/x-www-form-urlencoded")) {
    return;
  }
  const rawBody = await request.clone().text();
  const params = new URLSearchParams(rawBody);
  for (const key of params.keys()) {
    if (!ALLOWED_EXCHANGE_FORM_FIELDS.has(key)) {
      throw oauthError("invalid_request", `Unsupported parameter: ${key}`);
    }
  }
  for (const field of REJECTED_DUPLICATE_FIELDS) {
    if (params.getAll(field).length > 1) {
      throw oauthError("invalid_request", `${field} must not be repeated`);
    }
  }
}

export function parseScopeList(
  rawScope: string,
  errorCode: "invalid_scope" | "invalid_grant",
): string[] {
  if (rawScope.length === 0 || rawScope !== rawScope.trim()) {
    throw oauthError(errorCode, "Invalid scope format");
  }

  const parts = rawScope.split(" ");
  const result: string[] = [];
  const seen = new Set<string>();

  for (const token of parts) {
    if (token.length === 0 || !OAUTH_SCOPE_TOKEN_REGEX.test(token)) {
      throw oauthError(errorCode, "Malformed scope token");
    }
    if (!APPROVED_SCOPE_SET.has(token)) {
      throw oauthError(errorCode, `Unsupported scope: ${token}`);
    }
    if (!seen.has(token)) {
      seen.add(token);
      result.push(token);
    }
  }

  if (result.length === 0) {
    throw oauthError(errorCode, "Scope must not be empty");
  }

  return result;
}

export function parseAndValidateExchangeRequest(
  body: Record<string, unknown>,
  apiResourceUrl: string,
): ParsedTokenExchangeRequest {
  for (const key of Object.keys(body)) {
    if (!ALLOWED_EXCHANGE_FORM_FIELDS.has(key)) {
      throw oauthError("invalid_request", `Unsupported parameter: ${key}`);
    }
  }

  const grantType = parseSingleStringParam(body, "grant_type");
  if (grantType !== RFC8693_TOKEN_EXCHANGE_GRANT_TYPE) {
    throw oauthError("unsupported_grant_type", "Unsupported grant_type");
  }

  if (body.actor_token !== undefined || body.actor_token_type !== undefined) {
    throw oauthError(
      "invalid_request",
      "actor_token and actor_token_type are not supported",
    );
  }

  const subjectToken = parseSingleStringParam(body, "subject_token");
  if (!subjectToken || subjectToken.trim().length === 0 || subjectToken !== subjectToken.trim()) {
    throw oauthError("invalid_request", "subject_token is required");
  }

  const subjectTokenType = parseSingleStringParam(body, "subject_token_type");
  if (!subjectTokenType || subjectTokenType.length === 0) {
    throw oauthError("invalid_request", "subject_token_type is required");
  }
  if (subjectTokenType !== RFC8693_ACCESS_TOKEN_TYPE) {
    throw oauthError("unsupported_token_type", "Unsupported subject_token_type");
  }

  const requestedTokenType = parseSingleStringParam(body, "requested_token_type");
  if (
    requestedTokenType !== undefined &&
    requestedTokenType !== RFC8693_ACCESS_TOKEN_TYPE
  ) {
    throw oauthError("unsupported_token_type", "Unsupported requested_token_type");
  }

  const resource = parseSingleStringParam(body, "resource");
  if (!resource || resource !== apiResourceUrl) {
    throw oauthError("invalid_target", "Invalid target resource");
  }

  const audience = parseSingleStringParam(body, "audience");
  if (audience !== undefined && audience !== apiResourceUrl) {
    throw oauthError("invalid_target", "Invalid target audience");
  }

  const rawScope = parseSingleStringParam(body, "scope");
  if (rawScope === undefined) {
    throw oauthError("invalid_scope", "scope is required");
  }
  const requestedScopes = parseScopeList(rawScope, "invalid_scope");

  return {
    subjectToken,
    requestedScopes,
    resource,
  };
}

export function assertMcpSubjectTokenHeader(token: string): void {
  if (!COMPACT_JWS_REGEX.test(token)) {
    throw oauthError("invalid_grant", "Invalid subject_token format");
  }

  const headerSegment = token.split(".")[0];
  if (!headerSegment) {
    throw oauthError("invalid_grant", "Invalid subject_token header");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(headerSegment, "base64url").toString("utf8"));
  } catch {
    throw oauthError("invalid_grant", "Invalid subject_token header");
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw oauthError("invalid_grant", "Invalid subject_token header");
  }

  const header = parsed as { typ?: unknown; alg?: unknown };
  if (header.typ !== "at+jwt" || header.alg !== "EdDSA") {
    throw oauthError("invalid_grant", "Unsupported subject_token header");
  }
}

export function computeEffectiveExchangeScopes(params: {
  requestedScopes: readonly string[];
  subjectTokenScopes: readonly string[];
  consentScopes: readonly string[];
  serviceClientScopes: readonly string[];
}): string[] {
  const subjectSet = new Set(params.subjectTokenScopes);
  const consentSet = new Set(params.consentScopes);
  const serviceSet = new Set(params.serviceClientScopes);

  const effective: string[] = [];
  for (const scope of params.requestedScopes) {
    if (
      !APPROVED_SCOPE_SET.has(scope) ||
      !subjectSet.has(scope) ||
      !consentSet.has(scope) ||
      !serviceSet.has(scope)
    ) {
      throw oauthError(
        "invalid_scope",
        `Requested scope is not authorized: ${scope}`,
      );
    }
    effective.push(scope);
  }

  if (effective.length === 0) {
    throw oauthError("invalid_scope", "Effective scope set must not be empty");
  }

  return effective;
}

/**
 * Creates the Better Auth OAuthProviderExtension implementing RFC 8693 Token Exchange
 * (`urn:ietf:params:oauth:grant-type:token-exchange`) for `apps/mcp` -> `apps/api`.
 *
 * Concurrency note: consent verification and token issuance are not atomic; a consent
 * revocation committed immediately after the consent check may allow that in-flight
 * exchange to complete, bounded by the 60-second delegated API token lifetime.
 */
export function createTokenExchangeExtension({
  db,
  oauth,
  issuer,
  allowedClientId,
  rateLimit,
}: CreateTokenExchangeExtensionOptions): OAuthProviderExtension {
  const clientLimitEnabled = rateLimit?.client?.enabled !== false;
  const userLimitEnabled = rateLimit?.user?.enabled !== false;

  const clientRateStore = clientLimitEnabled
    ? createFixedWindowStore({
        windowMs: assertPositiveInteger(
          rateLimit?.client?.windowMs ??
            DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_WINDOW_MS,
          "tokenExchange.clientRateLimit.windowMs",
        ),
        maxRequests: assertPositiveInteger(
          rateLimit?.client?.maxRequests ??
            DEFAULT_TOKEN_EXCHANGE_CLIENT_RATE_LIMIT_MAX,
          "tokenExchange.clientRateLimit.maxRequests",
        ),
        maxTrackedKeys: assertPositiveInteger(
          rateLimit?.client?.maxTrackedKeys ??
            DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
          "tokenExchange.clientRateLimit.maxTrackedKeys",
        ),
        now: rateLimit?.client?.now ?? Date.now,
      })
    : null;

  const userRateStore = userLimitEnabled
    ? createFixedWindowStore({
        windowMs: assertPositiveInteger(
          rateLimit?.user?.windowMs ??
            DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_WINDOW_MS,
          "tokenExchange.userRateLimit.windowMs",
        ),
        maxRequests: assertPositiveInteger(
          rateLimit?.user?.maxRequests ??
            DEFAULT_TOKEN_EXCHANGE_USER_RATE_LIMIT_MAX,
          "tokenExchange.userRateLimit.maxRequests",
        ),
        maxTrackedKeys: assertPositiveInteger(
          rateLimit?.user?.maxTrackedKeys ??
            DEFAULT_RATE_LIMIT_MAX_TRACKED_KEYS,
          "tokenExchange.userRateLimit.maxTrackedKeys",
        ),
        now: rateLimit?.user?.now ?? Date.now,
      })
    : null;

  return {
    grants: {
      [RFC8693_TOKEN_EXCHANGE_GRANT_TYPE]: async ({ ctx, provider }) => {
        // 1. Authenticate confidential MCP service client via client_secret_basic.
        const authenticated = await provider.authenticateClient();
        if (
          !allowedClientId ||
          authenticated.clientId !== allowedClientId ||
          authenticated.method !== MCP_SERVICE_CLIENT_AUTH_METHOD ||
          authenticated.client.tokenEndpointAuthMethod !==
            MCP_SERVICE_CLIENT_AUTH_METHOD ||
          !authenticated.client.clientSecret ||
          authenticated.client.disabled
        ) {
          throw oauthError(
            "unauthorized_client",
            "Client is not authorized for token exchange",
          );
        }

        // Layer B: Authenticated client rate limit (keyed by verified clientId).
        if (clientRateStore) {
          const clientDecision = clientRateStore.consume(authenticated.clientId);
          if (!clientDecision.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              error: "temporarily_unavailable",
              error_description: "Client token-exchange rate limit exceeded",
            });
          }
        }

        // 2. Strictly validate RFC 8693 request parameters and multiplicity.
        await validateRawFormParams(ctx.request);
        const body = (ctx.body ?? {}) as Record<string, unknown>;
        const parsed = parseAndValidateExchangeRequest(
          body,
          oauth.apiResourceUrl,
        );

        // 3. Validate subject_token header & cryptographic/active state via Better Auth
        //    (called WITHOUT clientId to avoid cross-resource introspection rejection).
        assertMcpSubjectTokenHeader(parsed.subjectToken);

        let subjectPayload: Awaited<
          ReturnType<typeof provider.requireActiveAccessToken>
        >;
        try {
          subjectPayload = await provider.requireActiveAccessToken(
            parsed.subjectToken,
          );
        } catch (error) {
          if (isAPIError(error)) {
            throw oauthError("invalid_grant", "Invalid or inactive subject_token");
          }
          throw error;
        }

        // 4. Enforce ShadowAPI subject-token claim invariants.
        if (
          typeof subjectPayload.iss !== "string" ||
          subjectPayload.iss !== issuer
        ) {
          throw oauthError("invalid_grant", "Invalid subject_token issuer");
        }

        if (
          typeof subjectPayload.aud !== "string" ||
          subjectPayload.aud !== oauth.mcpResourceUrl
        ) {
          throw oauthError("invalid_grant", "Invalid subject_token audience");
        }

        const sub = subjectPayload.sub;
        const azp = subjectPayload.azp;
        if (
          typeof sub !== "string" ||
          !UUID_REGEX.test(sub) ||
          typeof azp !== "string" ||
          azp.length === 0 ||
          sub === azp
        ) {
          throw oauthError("invalid_grant", "Invalid subject_token subject");
        }

        // Layer C: Validated end-user rate limit (keyed by verified sub).
        if (userRateStore) {
          const userDecision = userRateStore.consume(sub);
          if (!userDecision.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              error: "temporarily_unavailable",
              error_description: "User token-exchange rate limit exceeded",
            });
          }
        }

        if (typeof subjectPayload.scope !== "string") {
          throw oauthError("invalid_grant", "Invalid subject_token scopes");
        }
        const subjectTokenScopes = parseScopeList(
          subjectPayload.scope,
          "invalid_grant",
        );

        // 5. Confirm subject user still exists in PostgreSQL auth.user.
        const [endUser] = await db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: user.emailVerified,
            image: user.image,
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
          })
          .from(user)
          .where(eq(user.id, sub))
          .limit(1);

        if (!endUser) {
          throw oauthError("invalid_grant", "Subject user does not exist");
        }

        // 6. Verify current user consent for (userId = sub, clientId = azp, referenceId IS NULL).
        const [consent] = await db
          .select({
            id: oauthConsent.id,
            scopes: oauthConsent.scopes,
            resources: oauthConsent.resources,
          })
          .from(oauthConsent)
          .where(
            and(
              eq(oauthConsent.userId, sub),
              eq(oauthConsent.clientId, azp),
              isNull(oauthConsent.referenceId),
            ),
          )
          .limit(1);

        if (
          !consent ||
          !consent.resources?.includes(oauth.mcpResourceUrl)
        ) {
          throw oauthError(
            "invalid_grant",
            "User consent is missing or revoked for this resource",
          );
        }

        // 7. Compute strict scope intersection (rejects any unauthorized/escalated scope).
        const effectiveScopes = computeEffectiveExchangeScopes({
          requestedScopes: parsed.requestedScopes,
          subjectTokenScopes,
          consentScopes: consent.scopes,
          serviceClientScopes: authenticated.client.scopes ?? [],
        });

        // 8. Issue short-lived (60s) API-audience delegated JWT with act.sub claim.
        return provider.issueTokens({
          client: authenticated.client,
          user: endUser,
          scopes: effectiveScopes,
          resources: [parsed.resource],
          accessTokenClaims: {
            act: { sub: authenticated.clientId },
          },
        });
      },
    },
  };
}
