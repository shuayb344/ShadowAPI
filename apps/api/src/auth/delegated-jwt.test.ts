import {
  createHmac,
  generateKeyPairSync,
  randomUUID,
  sign as cryptoSign,
  type KeyObject,
} from "node:crypto";
import type { JSONWebKeySet } from "jose";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "../db/client.js";
import type { Auth } from "./auth.js";
import {
  DelegatedAuthError,
  verifyDelegatedAccessToken,
  type AuthenticatedUser,
} from "./delegated-jwt.js";

const TEST_ISSUER = "https://api.shadowapi.com";
const TEST_API_AUDIENCE = "https://api.shadowapi.com";
const TEST_MCP_AUDIENCE = "https://mcp.shadowapi.com";
const TEST_CLIENT_ID = "shadowapi-mcp-client";
const TEST_USER_ID = randomUUID();

const TEST_USER: AuthenticatedUser = {
  id: TEST_USER_ID,
  name: "Delegated Test User",
  email: "delegated@example.com",
  emailVerified: true,
  image: null,
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

function createEd25519KeyPair(kid: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicJwk = publicKey.export({ format: "jwk" });
  return {
    kid,
    privateKey,
    jwk: {
      ...publicJwk,
      kid,
      alg: "EdDSA",
      use: "sig",
    },
  };
}

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function signEdDsaJwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  privateKey: KeyObject,
): string {
  const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
  const signature = cryptoSign(
    null,
    Buffer.from(signingInput, "utf8"),
    privateKey,
  ).toString("base64url");
  return `${signingInput}.${signature}`;
}

function signHs256Jwt(
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
  secret: string,
): string {
  const signingInput = `${encodeBase64UrlJson(header)}.${encodeBase64UrlJson(payload)}`;
  const signature = createHmac("sha256", secret)
    .update(signingInput, "utf8")
    .digest("base64url");
  return `${signingInput}.${signature}`;
}

function createValidPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000);
  return {
    iss: TEST_ISSUER,
    aud: TEST_API_AUDIENCE,
    sub: TEST_USER_ID,
    azp: TEST_CLIENT_ID,
    client_id: TEST_CLIENT_ID,
    scope: "projects:read endpoints:write",
    iat: now - 5,
    exp: now + 60,
    jti: "jti-test-1234567890",
    ...overrides,
  };
}

function createMockAuth(jwks: JSONWebKeySet): Auth {
  return {
    api: {
      getJwks: vi.fn().mockResolvedValue(jwks),
    },
  } as unknown as Auth;
}

describe("verifyDelegatedAccessToken", () => {
  const primaryKey = createEd25519KeyPair("kid-primary-1");
  const secondaryKey = createEd25519KeyPair("kid-secondary-2");
  const validJwks: JSONWebKeySet = { keys: [primaryKey.jwk] };

  function createDeps(overrides: {
    getJwks?: () => Promise<JSONWebKeySet>;
    findUserById?: (id: string) => Promise<AuthenticatedUser | null>;
    auth?: Auth;
  } = {}) {
    return {
      auth: overrides.auth ?? createMockAuth(validJwks),
      db: {} as Database,
      issuer: TEST_ISSUER,
      audience: TEST_API_AUDIENCE,
      jwksCacheKey: {},
      getJwks: overrides.getJwks ?? (async () => validJwks),
      findUserById:
        overrides.findUserById ??
        (async (id) => (id === TEST_USER_ID ? TEST_USER : null)),
    };
  }

  async function expectDelegatedError(
    promise: Promise<unknown>,
    expectedCode: DelegatedAuthError["code"],
    expectedStatus: DelegatedAuthError["statusCode"],
  ) {
    await expect(promise).rejects.toBeInstanceOf(DelegatedAuthError);
    await promise.catch((err: unknown) => {
      expect(err).toBeInstanceOf(DelegatedAuthError);
      const authErr = err as DelegatedAuthError;
      expect(authErr.code).toBe(expectedCode);
      expect(authErr.statusCode).toBe(expectedStatus);
    });
  }

  it("verifies a valid EdDSA at+jwt access token and returns oauth auth context", async () => {
    const payload = createValidPayload();
    const token = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      payload,
      primaryKey.privateKey,
    );

    const context = await verifyDelegatedAccessToken(token, createDeps());

    expect(context.kind).toBe("oauth");
    expect(context.user).toBe(TEST_USER);
    expect(context.clientId).toBe(TEST_CLIENT_ID);
    expect(Array.from(context.scopes).sort()).toEqual([
      "endpoints:write",
      "projects:read",
    ]);
    expect(context.token).toEqual({
      jti: payload.jti,
      iat: payload.iat,
      exp: payload.exp,
      iss: TEST_ISSUER,
      aud: TEST_API_AUDIENCE,
    });
  });

  it("uses auth.api.getJwks() by default for in-process verification", async () => {
    const mockAuth = createMockAuth(validJwks);
    const token = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );

    const context = await verifyDelegatedAccessToken(token, {
      auth: mockAuth,
      db: {} as Database,
      issuer: TEST_ISSUER,
      audience: TEST_API_AUDIENCE,
      findUserById: async (id) => (id === TEST_USER_ID ? TEST_USER : null),
    });

    expect(context.kind).toBe("oauth");
    expect(mockAuth.api.getJwks).toHaveBeenCalledTimes(1);
  });

  it("rejects empty, whitespace-padded, and malformed tokens", async () => {
    const deps = createDeps();
    await expectDelegatedError(
      verifyDelegatedAccessToken("", deps),
      "invalid_token",
      401,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken("not.a.valid.jwt.token", deps),
      "invalid_token",
      401,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken("a.b", deps),
      "invalid_token",
      401,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(" header.payload.sig ", deps),
      "invalid_token",
      401,
    );
  });

  it("rejects tokens signed with wrong algorithm (HS256 or none)", async () => {
    const hs256Token = signHs256Jwt(
      { alg: "HS256", typ: "at+jwt" },
      createValidPayload(),
      "some-symmetric-secret-key",
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(hs256Token, createDeps()),
      "invalid_token",
      401,
    );

    const noneToken = `${encodeBase64UrlJson({ alg: "none", typ: "at+jwt" })}.${encodeBase64UrlJson(createValidPayload())}.sig`;
    await expectDelegatedError(
      verifyDelegatedAccessToken(noneToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects wrong issuer", async () => {
    const token = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ iss: "https://evil.example.com" }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(token, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects wrong audience and MCP-audience tokens", async () => {
    const wrongAudToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ aud: "https://other.example.com" }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(wrongAudToken, createDeps()),
      "invalid_token",
      401,
    );

    const mcpAudToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ aud: TEST_MCP_AUDIENCE }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(mcpAudToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects missing or incorrect typ header (including application/at+jwt)", async () => {
    const missingTypToken = signEdDsaJwt(
      { alg: "EdDSA", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(missingTypToken, createDeps()),
      "invalid_token",
      401,
    );

    const jwtTypToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "JWT", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(jwtTypToken, createDeps()),
      "invalid_token",
      401,
    );

    const mediaTypToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "application/at+jwt", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(mediaTypToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects missing required claims (sub, azp, scope, exp, iat, jti)", async () => {
    const requiredClaims = ["sub", "azp", "scope", "exp", "iat", "jti"] as const;
    for (const claim of requiredClaims) {
      const payload = createValidPayload();
      delete payload[claim];
      const token = signEdDsaJwt(
        { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
        payload,
        primaryKey.privateKey,
      );
      await expectDelegatedError(
        verifyDelegatedAccessToken(token, createDeps()),
        "invalid_token",
        401,
      );
    }
  });

  it("rejects malformed scope claims", async () => {
    for (const badScope of [
      "",
      " ",
      "projects:read  endpoints:read",
      " projects:read",
      "projects:read ",
      123,
      ["projects:read"],
    ]) {
      const token = signEdDsaJwt(
        { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
        createValidPayload({ scope: badScope }),
        primaryKey.privateKey,
      );
      await expectDelegatedError(
        verifyDelegatedAccessToken(token, createDeps()),
        "invalid_token",
        401,
      );
    }
  });

  it("rejects expired tokens with expired_token", async () => {
    const now = Math.floor(Date.now() / 1000);
    const expiredToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ iat: now - 120, exp: now - 60 }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(expiredToken, createDeps()),
      "expired_token",
      401,
    );
  });

  it("rejects invalid signatures", async () => {
    // Signed with secondaryKey's private key while claiming primaryKey's kid
    const forgedToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload(),
      secondaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(forgedToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects tokens signed by an unknown signing key", async () => {
    const unknownKeyToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: secondaryKey.kid },
      createValidPayload(),
      secondaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(unknownKeyToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects client-credentials tokens where sub equals azp", async () => {
    const clientCredsUuid = randomUUID();
    const clientToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({
        sub: clientCredsUuid,
        azp: clientCredsUuid,
        client_id: clientCredsUuid,
      }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(clientToken, createDeps()),
      "invalid_token",
      401,
    );
  });

  it("rejects tokens whose sub does not identify an existing user", async () => {
    const missingUserToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ sub: randomUUID() }),
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(missingUserToken, createDeps()),
      "invalid_token",
      401,
    );

    const nonUuidSubToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload({ sub: "not-a-uuid" }),
      primaryKey.privateKey,
    );
    const findUserById = vi.fn().mockResolvedValue(TEST_USER);
    await expectDelegatedError(
      verifyDelegatedAccessToken(nonUuidSubToken, createDeps({ findUserById })),
      "invalid_token",
      401,
    );
    expect(findUserById).not.toHaveBeenCalled();
  });

  it("classifies JWKS infrastructure failures as 503 jwks_unavailable", async () => {
    const token = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );

    await expectDelegatedError(
      verifyDelegatedAccessToken(
        token,
        createDeps({
          getJwks: async () => {
            throw new Error("PostgreSQL connection refused");
          },
        }),
      ),
      "jwks_unavailable",
      503,
    );

    await expectDelegatedError(
      verifyDelegatedAccessToken(
        token,
        createDeps({
          getJwks: async () => ({}) as JSONWebKeySet,
        }),
      ),
      "jwks_unavailable",
      503,
    );
  });

  it("refreshes cached JWKS on unknown kid (key rotation) and verifies token signed with new key", async () => {
    const cacheKey = {};
    let currentJwks: JSONWebKeySet = { keys: [primaryKey.jwk] };
    const getJwks = vi.fn(async () => currentJwks);

    const token1 = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      createValidPayload(),
      primaryKey.privateKey,
    );
    const ctx1 = await verifyDelegatedAccessToken(token1, {
      ...createDeps({ getJwks }),
      jwksCacheKey: cacheKey,
    });
    expect(ctx1.kind).toBe("oauth");
    expect(getJwks).toHaveBeenCalledTimes(1);

    // Rotate key: JWKS now contains secondaryKey (kid-secondary-2)
    currentJwks = { keys: [primaryKey.jwk, secondaryKey.jwk] };
    const token2 = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: secondaryKey.kid },
      createValidPayload(),
      secondaryKey.privateKey,
    );
    const ctx2 = await verifyDelegatedAccessToken(token2, {
      ...createDeps({ getJwks }),
      jwksCacheKey: cacheKey,
    });
    expect(ctx2.kind).toBe("oauth");
    expect(getJwks).toHaveBeenCalledTimes(2);
  });

  it("rejects all array-valued, missing, null, and malformed aud claims while requiring exact single-string API audience", async () => {
    const rejectedAudiences: unknown[] = [
      [TEST_API_AUDIENCE],
      [TEST_API_AUDIENCE, "https://other.example.com"],
      [TEST_MCP_AUDIENCE, TEST_API_AUDIENCE],
      [TEST_MCP_AUDIENCE, "https://other.example.com"],
      null,
      123,
      "",
      { url: TEST_API_AUDIENCE },
    ];

    for (const badAud of rejectedAudiences) {
      const token = signEdDsaJwt(
        { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
        createValidPayload({ aud: badAud }),
        primaryKey.privateKey,
      );
      await expectDelegatedError(
        verifyDelegatedAccessToken(token, createDeps()),
        "invalid_token",
        401,
      );
    }

    const missingAudPayload = createValidPayload();
    delete missingAudPayload.aud;
    const missingAudToken = signEdDsaJwt(
      { alg: "EdDSA", typ: "at+jwt", kid: primaryKey.kid },
      missingAudPayload,
      primaryKey.privateKey,
    );
    await expectDelegatedError(
      verifyDelegatedAccessToken(missingAudToken, createDeps()),
      "invalid_token",
      401,
    );
  });
});
