import { eq } from "drizzle-orm";
import { verifyJwsAccessToken } from "better-auth/oauth2";
import type { JSONWebKeySet } from "jose";

import type { Database } from "../db/client.js";
import { user } from "../db/schema.js";
import type { Auth } from "./auth.js";

export type AuthenticatedUser = Auth["$Infer"]["Session"]["user"];

export interface SessionAuthContext {
  kind: "session";
  user: AuthenticatedUser;
}

export interface DelegatedOAuthTokenMetadata {
  jti: string;
  iat: number;
  exp: number;
  iss: string;
  aud: string;
}

export interface DelegatedOAuthAuthContext {
  kind: "oauth";
  user: AuthenticatedUser;
  clientId: string;
  scopes: ReadonlySet<string>;
  token: DelegatedOAuthTokenMetadata;
}

export type AuthContext = SessionAuthContext | DelegatedOAuthAuthContext;

export type DelegatedAuthErrorCode =
  | "invalid_token"
  | "expired_token"
  | "jwks_unavailable";

/**
 * Typed authentication/infrastructure error for delegated JWT verification.
 *
 * Messages are intentionally generic so cryptographic details, key IDs, or
 * internal stack traces are never exposed to callers.
 */
export class DelegatedAuthError extends Error {
  readonly code: DelegatedAuthErrorCode;
  readonly statusCode: 401 | 503;

  constructor(
    code: DelegatedAuthErrorCode,
    statusCode: 401 | 503,
    message: string,
  ) {
    super(message);
    this.name = "DelegatedAuthError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

class JwksFetchError extends Error {
  constructor(cause?: unknown) {
    super("JWKS fetch failed", { cause });
    this.name = "JwksFetchError";
  }
}

export interface DelegatedTokenVerificationDependencies {
  auth: Auth;
  db: Database;
  issuer: string;
  audience: string;
  /** Optional JWKS fetcher override (defaults to `() => auth.api.getJwks()`). */
  getJwks?: () => Promise<JSONWebKeySet>;
  /** Optional cache key for Better Auth's JWKS cache (defaults to `auth`). */
  jwksCacheKey?: object;
  /** Optional user lookup override for unit tests (defaults to PostgreSQL `auth.user`). */
  findUserById?: (userId: string) => Promise<AuthenticatedUser | null>;
}

const COMPACT_JWS_REGEX = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OAUTH_SCOPE_TOKEN_REGEX = /^[\x21\x23-\x5b\x5d-\x7e]+$/;

const REQUIRED_DELEGATED_CLAIMS = [
  "sub",
  "azp",
  "scope",
  "exp",
  "iat",
  "jti",
] as const;

const JOSE_JWKS_INFRASTRUCTURE_ERROR_CODES = new Set([
  "ERR_JWKS_TIMEOUT",
  "ERR_JWKS_INVALID",
  "ERR_JWKS_MULTIPLE_MATCHING_KEYS",
]);

function invalidTokenError(message = "Invalid access token"): DelegatedAuthError {
  return new DelegatedAuthError("invalid_token", 401, message);
}

function parseProtectedHeader(token: string): { typ?: unknown; alg?: unknown } {
  const headerSegment = token.split(".")[0];
  if (!headerSegment) {
    throw invalidTokenError();
  }

  let parsed: unknown;
  try {
    const decoded = Buffer.from(headerSegment, "base64url").toString("utf8");
    parsed = JSON.parse(decoded);
  } catch {
    throw invalidTokenError();
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw invalidTokenError();
  }

  return parsed as { typ?: unknown; alg?: unknown };
}

function parseScopeClaim(scope: unknown): ReadonlySet<string> {
  if (typeof scope !== "string" || scope.length === 0) {
    throw invalidTokenError();
  }

  const tokens = scope.split(" ");
  if (tokens.some((item) => !OAUTH_SCOPE_TOKEN_REGEX.test(item))) {
    throw invalidTokenError();
  }

  return new Set(tokens);
}

function validateAudienceClaim(
  aud: unknown,
  expectedAudience: string,
): string {
  if (typeof aud === "string" && aud === expectedAudience) {
    return aud;
  }

  throw invalidTokenError();
}

function getErrorCode(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  }
  return undefined;
}

function getErrorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

async function queryUserById(
  db: Database,
  userId: string,
): Promise<AuthenticatedUser | null> {
  const [foundUser] = await db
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
    .where(eq(user.id, userId))
    .limit(1);

  return foundUser ?? null;
}

/**
 * Verifies a delegated OAuth JWT access token (`at+jwt`) using Better Auth's
 * JWKS infrastructure and resolves the authenticated user from PostgreSQL.
 */
export async function verifyDelegatedAccessToken(
  token: string,
  dependencies: DelegatedTokenVerificationDependencies,
): Promise<DelegatedOAuthAuthContext> {
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token !== token.trim() ||
    !COMPACT_JWS_REGEX.test(token)
  ) {
    throw invalidTokenError();
  }

  // Explicitly enforce exact protected header `typ: "at+jwt"` and `alg: "EdDSA"`
  // before signature verification (jose normalizes `typ` case-insensitively and
  // allows `application/at+jwt`; verifyJwsAccessToken discards protectedHeader).
  const protectedHeader = parseProtectedHeader(token);
  if (protectedHeader.typ !== "at+jwt" || protectedHeader.alg !== "EdDSA") {
    throw invalidTokenError();
  }

  const getJwks =
    dependencies.getJwks ?? (() => dependencies.auth.api.getJwks());
  const jwksCacheKey = dependencies.jwksCacheKey ?? dependencies.auth;

  const jwksFetch = async (): Promise<JSONWebKeySet> => {
    let jwks: JSONWebKeySet;
    try {
      jwks = await getJwks();
    } catch (error) {
      throw new JwksFetchError(error);
    }

    if (
      typeof jwks !== "object" ||
      jwks === null ||
      !Array.isArray(jwks.keys)
    ) {
      throw new JwksFetchError();
    }

    return jwks;
  };

  let payload: Awaited<ReturnType<typeof verifyJwsAccessToken>>;
  try {
    payload = await verifyJwsAccessToken(token, {
      jwksFetch,
      jwksCacheKey,
      verifyOptions: {
        algorithms: ["EdDSA"],
        issuer: dependencies.issuer,
        audience: dependencies.audience,
        typ: "at+jwt",
        requiredClaims: [...REQUIRED_DELEGATED_CLAIMS],
      },
    });
  } catch (error) {
    const errorCode = getErrorCode(error);
    const errorName = getErrorName(error);

    if (
      error instanceof JwksFetchError ||
      (errorCode !== undefined &&
        JOSE_JWKS_INFRASTRUCTURE_ERROR_CODES.has(errorCode))
    ) {
      throw new DelegatedAuthError(
        "jwks_unavailable",
        503,
        "Authentication service temporarily unavailable",
      );
    }

    if (errorCode === "ERR_JWT_EXPIRED" || errorName === "JWTExpired") {
      throw new DelegatedAuthError(
        "expired_token",
        401,
        "Access token has expired",
      );
    }

    throw invalidTokenError();
  }

  const sub = payload.sub;
  const azp = payload.azp;
  const jti = payload.jti;
  const iat = payload.iat;
  const exp = payload.exp;
  const iss = payload.iss;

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
    !Number.isFinite(exp) ||
    typeof iss !== "string" ||
    iss !== dependencies.issuer
  ) {
    throw invalidTokenError();
  }

  const aud = validateAudienceClaim(payload.aud, dependencies.audience);
  const scopes = parseScopeClaim(payload.scope);

  const findUser =
    dependencies.findUserById ??
    ((userId: string) => queryUserById(dependencies.db, userId));
  const authenticatedUser = await findUser(sub);

  if (!authenticatedUser) {
    throw invalidTokenError();
  }

  return {
    kind: "oauth",
    user: authenticatedUser,
    clientId: azp,
    scopes,
    token: {
      jti,
      iat,
      exp,
      iss,
      aud,
    },
  };
}
