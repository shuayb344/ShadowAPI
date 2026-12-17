import type { OAuthTokenVerifier } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import {
  createRemoteJWKSet,
  customFetch,
  errors as joseErrors,
  jwtVerify,
  type FetchImplementation,
  type JWTPayload,
} from "jose";
import type { McpConfig } from "../config.js";
import { APPROVED_MCP_SCOPE_SET } from "./scopes.js";

/**
 * Maximum allowed clock skew (in seconds) applied consistently to `exp`, `nbf`,
 * and future `iat` checks.
 */
export const DEFAULT_CLOCK_TOLERANCE_SECONDS = 30;

const COMPACT_JWS_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OAUTH_SCOPE_TOKEN_REGEX = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

const UNSUPPORTED_EMBEDDED_KEY_HEADERS = new Set([
  "jwk",
  "jku",
  "x5u",
  "x5c",
]);

export class McpInvalidTokenError extends Error {
  constructor(message = "Invalid access token") {
    super(message);
    this.name = "McpInvalidTokenError";
  }
}

export class McpJwksUnavailableError extends Error {
  constructor(message = "Authentication service temporarily unavailable") {
    super(message);
    this.name = "McpJwksUnavailableError";
  }
}

export class McpAuthInternalError extends Error {
  constructor(message = "Unexpected token verification error") {
    super(message);
    this.name = "McpAuthInternalError";
  }
}

class JwksFetchError extends Error {
  constructor(cause?: unknown) {
    super("JWKS fetch failed", { cause });
    this.name = "JwksFetchError";
  }
}

export interface McpTokenVerifierOptions {
  clockToleranceSeconds?: number;
  jwksOptions?: {
    timeoutDuration?: number;
    cooldownDuration?: number;
    cacheMaxAge?: number;
  };
}

function validateCompactTokenHeader(token: string): void {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token !== token.trim() ||
    !COMPACT_JWS_REGEX.test(token)
  ) {
    throw new McpInvalidTokenError();
  }

  const headerSegment = token.split(".")[0];
  if (!headerSegment) {
    throw new McpInvalidTokenError();
  }

  let parsed: unknown;
  try {
    const decoded = Buffer.from(headerSegment, "base64url").toString("utf8");
    parsed = JSON.parse(decoded);
  } catch {
    throw new McpInvalidTokenError();
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new McpInvalidTokenError();
  }

  const header = parsed as Record<string, unknown>;
  if (header.typ !== "at+jwt" || header.alg !== "EdDSA") {
    throw new McpInvalidTokenError();
  }

  for (const key of UNSUPPORTED_EMBEDDED_KEY_HEADERS) {
    if (header[key] !== undefined) {
      throw new McpInvalidTokenError();
    }
  }

  if (header.crit !== undefined) {
    throw new McpInvalidTokenError();
  }

  if (
    header.kid !== undefined &&
    (typeof header.kid !== "string" || header.kid.trim().length === 0)
  ) {
    throw new McpInvalidTokenError();
  }
}

function parseScopes(rawScope: unknown): string[] {
  if (typeof rawScope !== "string" || rawScope.length === 0) {
    throw new McpInvalidTokenError();
  }

  const parts = rawScope.split(" ");
  const seen = new Set<string>();

  for (const scope of parts) {
    if (
      scope.length === 0 ||
      !OAUTH_SCOPE_TOKEN_REGEX.test(scope) ||
      !APPROVED_MCP_SCOPE_SET.has(scope) ||
      seen.has(scope)
    ) {
      throw new McpInvalidTokenError();
    }
    seen.add(scope);
  }

  return parts;
}

function classifyJoseError(error: unknown): Error {
  if (error instanceof JwksFetchError) {
    return new McpJwksUnavailableError();
  }

  if (
    error instanceof joseErrors.JWKSTimeout ||
    error instanceof joseErrors.JWKSInvalid ||
    error instanceof joseErrors.JWKSMultipleMatchingKeys
  ) {
    return new McpJwksUnavailableError();
  }

  if (error instanceof joseErrors.JOSEError && error.code === "ERR_JOSE_GENERIC") {
    return new McpJwksUnavailableError();
  }

  if (
    error instanceof joseErrors.JWTExpired ||
    error instanceof joseErrors.JWTClaimValidationFailed ||
    error instanceof joseErrors.JWSInvalid ||
    error instanceof joseErrors.JWSSignatureVerificationFailed ||
    error instanceof joseErrors.JOSEAlgNotAllowed ||
    error instanceof joseErrors.JOSENotSupported ||
    error instanceof joseErrors.JWTInvalid ||
    error instanceof joseErrors.JWKInvalid ||
    error instanceof joseErrors.JWKSNoMatchingKey
  ) {
    return new McpInvalidTokenError();
  }

  return new McpAuthInternalError();
}

function validateClaims(
  payload: JWTPayload,
  config: Pick<McpConfig, "oauthIssuerUrl" | "mcpResourceUrl">,
  clockToleranceSeconds: number,
  originalToken: string,
): AuthInfo {
  if (
    typeof payload.iss !== "string" ||
    payload.iss !== config.oauthIssuerUrl ||
    typeof payload.aud !== "string" ||
    payload.aud !== config.mcpResourceUrl
  ) {
    throw new McpInvalidTokenError();
  }

  if (payload.cnf !== undefined || payload.act !== undefined) {
    throw new McpInvalidTokenError();
  }

  const sub = payload.sub;
  const azp = payload.azp;
  const jti = payload.jti;
  const iat = payload.iat;
  const exp = payload.exp;

  if (
    typeof sub !== "string" ||
    !UUID_REGEX.test(sub) ||
    typeof azp !== "string" ||
    azp.length === 0 ||
    sub === azp ||
    typeof jti !== "string" ||
    jti.length === 0 ||
    typeof iat !== "number" ||
    !Number.isFinite(iat) ||
    typeof exp !== "number" ||
    !Number.isFinite(exp)
  ) {
    throw new McpInvalidTokenError();
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (iat > nowSeconds + clockToleranceSeconds) {
    throw new McpInvalidTokenError();
  }

  if (
    payload.client_id !== undefined &&
    (typeof payload.client_id !== "string" || payload.client_id !== azp)
  ) {
    throw new McpInvalidTokenError();
  }

  let sid: string | undefined;
  if (payload.sid !== undefined) {
    if (typeof payload.sid !== "string" || payload.sid.length === 0) {
      throw new McpInvalidTokenError();
    }
    sid = payload.sid;
  }

  const scopes = parseScopes(payload.scope);

  return {
    token: originalToken,
    clientId: azp,
    scopes,
    expiresAt: exp,
    resource: new URL(config.mcpResourceUrl),
    extra: {
      sub,
      jti,
      ...(sid !== undefined ? { sid } : {}),
    },
  };
}

/**
 * Creates an MCP SDK-compatible `OAuthTokenVerifier` using `jose`'s remote JWKS
 * resolver (redirect-refusing) and strict `at+jwt` (`EdDSA`) validation.
 */
export function createMcpTokenVerifier(
  config: Pick<McpConfig, "oauthIssuerUrl" | "oauthJwksUrl" | "mcpResourceUrl">,
  options: McpTokenVerifierOptions = {},
): OAuthTokenVerifier {
  const clockToleranceSeconds =
    options.clockToleranceSeconds ?? DEFAULT_CLOCK_TOLERANCE_SECONDS;

  const jwksFetch: FetchImplementation = async (url, init) => {
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        redirect: "error",
      });
    } catch (error) {
      throw new JwksFetchError(error);
    }

    if (!response.ok) {
      throw new JwksFetchError();
    }

    return response;
  };

  const jwks = createRemoteJWKSet(new URL(config.oauthJwksUrl), {
    timeoutDuration: options.jwksOptions?.timeoutDuration,
    cooldownDuration: options.jwksOptions?.cooldownDuration,
    cacheMaxAge: options.jwksOptions?.cacheMaxAge,
    [customFetch]: jwksFetch,
  });

  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      validateCompactTokenHeader(token);

      let verified: Awaited<ReturnType<typeof jwtVerify>>;
      try {
        verified = await jwtVerify(token, jwks, {
          algorithms: ["EdDSA"],
          issuer: config.oauthIssuerUrl,
          audience: config.mcpResourceUrl,
          typ: "at+jwt",
          clockTolerance: clockToleranceSeconds,
          requiredClaims: ["sub", "azp", "scope", "jti", "iat", "exp"],
        });
      } catch (error) {
        throw classifyJoseError(error);
      }

      if (
        verified.protectedHeader.typ !== "at+jwt" ||
        verified.protectedHeader.alg !== "EdDSA"
      ) {
        throw new McpInvalidTokenError();
      }

      return validateClaims(
        verified.payload,
        config,
        clockToleranceSeconds,
        token,
      );
    },
  };
}
