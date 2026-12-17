import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SHADOWAPI_OAUTH_SCOPES } from "./scopes.js";
import {
  createMcpTokenVerifier,
  McpInvalidTokenError,
  McpJwksUnavailableError,
} from "./verifier.js";

const ISSUER = "https://api.shadowapi.com";
const MCP_RESOURCE = "https://mcp.shadowapi.com";
const USER_UUID = "11111111-2222-4333-8444-555555555555";
const CLIENT_ID = "https://client.example.com/oauth-client.json";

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
  headerOverrides: Record<string, unknown> = {},
): Promise<string> {
  const header = {
    alg: "EdDSA",
    typ: "at+jwt",
    kid: keyPair.kid,
    ...headerOverrides,
  };
  return new SignJWT(claims)
    .setProtectedHeader(header as Parameters<SignJWT["setProtectedHeader"]>[0])
    .sign(keyPair.privateKey);
}

describe("createMcpTokenVerifier", () => {
  let primaryKey: TestKeyPair;
  let rotatedKey: TestKeyPair;
  let rogueKey: TestKeyPair;

  let jwksServer: Server;
  let jwksUrl: string;
  let jwksKeys: JWK[];
  let jwksFetchCount = 0;
  let jwksResponseMode: "ok" | "error_500" | "redirect" | "invalid_json" = "ok";

  beforeAll(async () => {
    primaryKey = await createEd25519KeyPair("key-1");
    rotatedKey = await createEd25519KeyPair("key-2");
    rogueKey = await createEd25519KeyPair("key-1");
    jwksKeys = [primaryKey.publicJwk];

    jwksServer = http.createServer((_req, res) => {
      jwksFetchCount += 1;
      if (jwksResponseMode === "error_500") {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "server_error" }));
        return;
      }
      if (jwksResponseMode === "redirect") {
        res.writeHead(302, { location: "https://evil.example.com/jwks" });
        res.end();
        return;
      }
      if (jwksResponseMode === "invalid_json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end("{not-valid-json");
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ keys: jwksKeys }));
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
    jwksKeys = [primaryKey.publicJwk];
    jwksFetchCount = 0;
    jwksResponseMode = "ok";
  });

  function makeVerifier(cooldownDuration = 0) {
    return createMcpTokenVerifier(
      {
        oauthIssuerUrl: ISSUER,
        oauthJwksUrl: jwksUrl,
        mcpResourceUrl: MCP_RESOURCE,
      },
      {
        jwksOptions: {
          cooldownDuration,
          cacheMaxAge: 60_000,
          timeoutDuration: 1_000,
        },
      },
    );
  }

  it("verifies a valid EdDSA at+jwt token and returns minimal AuthInfo", async () => {
    const verifier = makeVerifier();
    const claims = buildValidClaims();
    const token = await signTestJwt(primaryKey, claims);

    const authInfo = await verifier.verifyAccessToken(token);

    expect(authInfo).toEqual({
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
    expect(authInfo.extra).not.toHaveProperty("iss");
    expect(authInfo.extra).not.toHaveProperty("aud");
  });

  it("accepts all nine approved ShadowAPI scopes and omits sid when absent", async () => {
    const verifier = makeVerifier();
    const claims = buildValidClaims({
      scope: SHADOWAPI_OAUTH_SCOPES.join(" "),
      sid: undefined,
    });
    delete claims.sid;
    const token = await signTestJwt(primaryKey, claims);

    const authInfo = await verifier.verifyAccessToken(token);
    expect(authInfo.scopes).toEqual([...SHADOWAPI_OAUTH_SCOPES]);
    expect(authInfo.extra).toEqual({
      sub: USER_UUID,
      jti: "jti-1234567890",
    });
  });

  it("rejects missing, whitespace-padded, or malformed compact JWTs", async () => {
    const verifier = makeVerifier();
    const valid = await signTestJwt(primaryKey, buildValidClaims());

    for (const bad of [
      "",
      "   ",
      "not-a-jwt",
      "a.b",
      "a.b.c.d",
      ` ${valid}`,
      "!!!.@@@.###",
      `${Buffer.from("not-json").toString("base64url")}.e30.sig`,
      `${Buffer.from("[]").toString("base64url")}.e30.sig`,
    ]) {
      await expect(verifier.verifyAccessToken(bad)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects tokens with invalid signatures without leaking key material", async () => {
    const verifier = makeVerifier();
    const token = await signTestJwt(rogueKey, buildValidClaims());

    let caught: unknown;
    try {
      await verifier.verifyAccessToken(token);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(McpInvalidTokenError);
    expect((caught as Error).message).not.toContain(token);
    expect((caught as Error).message).not.toContain("key-1");
  });

  it("rejects wrong issuer, wrong audience, and audience arrays (including 1-element)", async () => {
    const verifier = makeVerifier();

    const wrongIssuer = await signTestJwt(
      primaryKey,
      buildValidClaims({ iss: "https://evil.example.com" }),
    );
    const wrongAudience = await signTestJwt(
      primaryKey,
      buildValidClaims({ aud: "https://api.shadowapi.com" }),
    );
    const singleArrayAudience = await signTestJwt(
      primaryKey,
      buildValidClaims({ aud: [MCP_RESOURCE] }),
    );
    const multiArrayAudience = await signTestJwt(
      primaryKey,
      buildValidClaims({ aud: [MCP_RESOURCE, "https://api.shadowapi.com"] }),
    );

    for (const bad of [
      wrongIssuer,
      wrongAudience,
      singleArrayAudience,
      multiArrayAudience,
    ]) {
      await expect(verifier.verifyAccessToken(bad)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects wrong typ, wrong alg, embedded key headers, and crit headers", async () => {
    const verifier = makeVerifier();

    const wrongTypJwt = await signTestJwt(primaryKey, buildValidClaims(), {
      typ: "JWT",
    });
    const wrongTypApp = await signTestJwt(primaryKey, buildValidClaims(), {
      typ: "application/at+jwt",
    });
    const wrongAlgHeader = Buffer.from(
      JSON.stringify({ alg: "HS256", typ: "at+jwt", kid: "key-1" }),
    ).toString("base64url");
    const wrongAlgToken = `${wrongAlgHeader}.${Buffer.from(
      JSON.stringify(buildValidClaims()),
    ).toString("base64url")}.sig`;
    const embeddedJwk = await signTestJwt(primaryKey, buildValidClaims(), {
      jwk: primaryKey.publicJwk,
    });
    const critHeaderSegment = Buffer.from(
      JSON.stringify({
        alg: "EdDSA",
        typ: "at+jwt",
        kid: "key-1",
        crit: ["x-unsupported"],
      }),
    ).toString("base64url");
    const critHeader = `${critHeaderSegment}.${Buffer.from(
      JSON.stringify(buildValidClaims()),
    ).toString("base64url")}.sig`;

    for (const bad of [
      wrongTypJwt,
      wrongTypApp,
      wrongAlgToken,
      embeddedJwk,
      critHeader,
    ]) {
      await expect(verifier.verifyAccessToken(bad)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects expired tokens and future nbf beyond clock tolerance", async () => {
    const verifier = makeVerifier();
    const now = Math.floor(Date.now() / 1000);

    const expired = await signTestJwt(
      primaryKey,
      buildValidClaims({ iat: now - 300, exp: now - 60 }),
    );
    const futureNbf = await signTestJwt(
      primaryKey,
      buildValidClaims({ nbf: now + 120 }),
    );

    await expect(verifier.verifyAccessToken(expired)).rejects.toThrow(
      McpInvalidTokenError,
    );
    await expect(verifier.verifyAccessToken(futureNbf)).rejects.toThrow(
      McpInvalidTokenError,
    );
  });

  it("rejects missing/invalid sub, missing azp, sub === azp, and mismatched client_id", async () => {
    const verifier = makeVerifier();

    const missingSub = buildValidClaims();
    delete missingSub.sub;
    const badUuidSub = buildValidClaims({ sub: "not-a-uuid" });
    const missingAzp = buildValidClaims();
    delete missingAzp.azp;
    const subEqualsAzp = buildValidClaims({ azp: USER_UUID, client_id: USER_UUID });
    const mismatchedClientId = buildValidClaims({ client_id: "other-client" });

    for (const claims of [
      missingSub,
      badUuidSub,
      missingAzp,
      subEqualsAzp,
      mismatchedClientId,
    ]) {
      const token = await signTestJwt(primaryKey, claims);
      await expect(verifier.verifyAccessToken(token)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects missing, malformed, duplicate, unapproved, openid, and offline_access scopes", async () => {
    const verifier = makeVerifier();

    const missingScope = buildValidClaims();
    delete missingScope.scope;

    for (const claims of [
      missingScope,
      buildValidClaims({ scope: "" }),
      buildValidClaims({ scope: "projects:read  endpoints:read" }),
      buildValidClaims({ scope: "projects:read projects:read" }),
      buildValidClaims({ scope: "admin:all" }),
      buildValidClaims({ scope: "projects:read openid" }),
      buildValidClaims({ scope: "projects:read offline_access" }),
    ]) {
      const token = await signTestJwt(primaryKey, claims);
      await expect(verifier.verifyAccessToken(token)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects missing jti, invalid iat, unreasonably future iat, cnf, and act claims", async () => {
    const verifier = makeVerifier();
    const now = Math.floor(Date.now() / 1000);

    const missingJti = buildValidClaims();
    delete missingJti.jti;
    const invalidIat = buildValidClaims({ iat: "not-a-number" });
    const futureIat = buildValidClaims({ iat: now + 120 });
    const withCnf = buildValidClaims({ cnf: { jkt: "abc" } });
    const withAct = buildValidClaims({ act: { sub: "shadowapi-mcp-service" } });

    for (const claims of [
      missingJti,
      invalidIat,
      futureIat,
      withCnf,
      withAct,
    ]) {
      const token = await signTestJwt(primaryKey, claims);
      await expect(verifier.verifyAccessToken(token)).rejects.toThrow(
        McpInvalidTokenError,
      );
    }
  });

  it("rejects unknown kid with McpInvalidTokenError when JWKS endpoint is healthy", async () => {
    const verifier = makeVerifier();
    const token = await signTestJwt(rotatedKey, buildValidClaims());

    await expect(verifier.verifyAccessToken(token)).rejects.toThrow(
      McpInvalidTokenError,
    );
  });

  it("caches JWKS across requests and refetches on key rotation", async () => {
    const verifier = makeVerifier(0);
    const token1 = await signTestJwt(primaryKey, buildValidClaims());
    const token2 = await signTestJwt(primaryKey, buildValidClaims());

    await verifier.verifyAccessToken(token1);
    await verifier.verifyAccessToken(token2);
    expect(jwksFetchCount).toBe(1);

    // Rotate keys on the JWKS endpoint and verify with the new kid.
    jwksKeys = [primaryKey.publicJwk, rotatedKey.publicJwk];
    const rotatedToken = await signTestJwt(rotatedKey, buildValidClaims());
    const authInfo = await verifier.verifyAccessToken(rotatedToken);

    expect(authInfo.clientId).toBe(CLIENT_ID);
    expect(jwksFetchCount).toBe(2);
  });

  it("throws McpJwksUnavailableError on JWKS HTTP 500, redirects, invalid JSON, or unreachable host", async () => {
    const token = await signTestJwt(primaryKey, buildValidClaims());

    for (const mode of ["error_500", "redirect", "invalid_json"] as const) {
      jwksResponseMode = mode;
      const verifier = makeVerifier();
      await expect(verifier.verifyAccessToken(token)).rejects.toThrow(
        McpJwksUnavailableError,
      );
    }

    const unreachableVerifier = createMcpTokenVerifier({
      oauthIssuerUrl: ISSUER,
      oauthJwksUrl: "http://127.0.0.1:1/api/auth/jwks",
      mcpResourceUrl: MCP_RESOURCE,
    });
    await expect(unreachableVerifier.verifyAccessToken(token)).rejects.toThrow(
      McpJwksUnavailableError,
    );
  });
});
