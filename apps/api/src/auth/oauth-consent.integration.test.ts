import { createHash, randomUUID } from "node:crypto";
import { makeSignature } from "better-auth/crypto";
import { and, eq, inArray, like } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createDatabaseConnection, type DatabaseConnection } from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  oauthClient,
  oauthConsent,
  oauthResource,
  user,
  verification,
} from "../db/schema.js";
import { createAuth } from "./auth.js";
import {
  signClientIpRequest,
  VERIFIED_CLIENT_IP_HEADER,
} from "./client-ip-signature.js";
import type { AuthConfig } from "./config.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

function createS256CodeChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

function canonicalizeOAuthQueryParams(params: URLSearchParams): URLSearchParams {
  const canonical = new URLSearchParams();
  const entries = [...params.entries()].sort(([keyA, valueA], [keyB, valueB]) => {
    if (keyA < keyB) return -1;
    if (keyA > keyB) return 1;
    if (valueA < valueB) return -1;
    if (valueA > valueB) return 1;
    return 0;
  });
  for (const [key, value] of entries) {
    canonical.append(key, value);
  }
  return canonical;
}

async function createExpiredSignedOAuthQuery(
  signedOAuthQuery: string,
  secret: string,
): Promise<string> {
  const params = new URLSearchParams(signedOAuthQuery);
  params.set("exp", String(Math.floor(Date.now() / 1000) - 120));
  params.delete("sig");
  const sig = await makeSignature(
    canonicalizeOAuthQueryParams(params).toString(),
    secret,
  );
  params.set("sig", sig);
  return params.toString();
}

describeWithDatabase("Better Auth OAuth Authorization Initiation (shadowapi_test)", () => {
  let connection: DatabaseConnection;
  let auth: ReturnType<typeof createAuth>;
  let app: ReturnType<typeof createApp>;

  const runId = randomUUID();
  const baseUrl = "http://localhost:3000";
  const frontendUrl = "https://app.test.example.com";
  const authSecret = "test-oauth-consent-integration-secret-at-least-32-bytes!";
  const mcpResourceUrl = `https://mcp-${runId}.example.com`;
  const apiResourceUrl = `https://api-${runId}.example.com`;

  const createdClientIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdResourceIdentifiers: string[] = [mcpResourceUrl, apiResourceUrl];

  async function createTestClient(options: {
    prefix: string;
    name: string;
    redirectUri?: string;
    scopes: string[];
    resources?: string[];
  }) {
    const ctx = await auth.$context;
    const clientId = `${options.prefix}-${randomUUID()}`;
    const redirectUri =
      options.redirectUri ?? "https://mcp-client.example.com/oauth/callback";
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        name: options.name,
        userId: null,
        redirectUris: [redirectUri],
        scopes: options.scopes,
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
      },
    });

    for (const resourceId of options.resources ?? [mcpResourceUrl]) {
      await ctx.adapter.create({
        model: "oauthClientResource",
        data: {
          clientId,
          resourceId,
        },
      });
    }

    return { clientId, redirectUri };
  }

  async function signUpTestUser(namePrefix: string, origin = frontendUrl) {
    const userEmail = `${namePrefix}-${randomUUID()}@example.com`;
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", origin)
      .send({
        name: `OAuth ${namePrefix} User`,
        email: userEmail,
        password: "Password123!",
      });
    expect(signUpRes.status).toBe(200);
    const userId = signUpRes.body?.user?.id as string | undefined;
    expect(userId).toBeTypeOf("string");
    createdUserIds.push(userId!);

    const cookieHeader = extractCookies(signUpRes);
    expect(cookieHeader).not.toBe("");

    return { userId: userId!, cookieHeader };
  }

  async function initiateConsentRedirect(params: {
    cookieHeader: string;
    clientId: string;
    redirectUri: string;
    scope: string;
    state: string;
    codeChallenge: string;
    resource?: string;
  }) {
    const authorizeRes = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", params.cookieHeader)
      .query({
        response_type: "code",
        client_id: params.clientId,
        redirect_uri: params.redirectUri,
        code_challenge: params.codeChallenge,
        code_challenge_method: "S256",
        state: params.state,
        scope: params.scope,
        resource: params.resource ?? mcpResourceUrl,
      });

    expect(authorizeRes.status).toBe(302);
    const consentLocation = authorizeRes.headers.location;
    expect(consentLocation).toBeTypeOf("string");

    const consentUrl = new URL(consentLocation);
    expect(`${consentUrl.origin}${consentUrl.pathname}`).toBe(
      `${frontendUrl}/consent`,
    );
    const signedOAuthQuery = consentUrl.search.slice(1);
    expect(signedOAuthQuery).not.toBe("");

    return { authorizeRes, consentUrl, signedOAuthQuery };
  }

  async function findAuthorizationCodeVerifications(
    clientId: string,
    userId?: string,
  ) {
    const candidateVerifications = await connection.db
      .select()
      .from(verification)
      .where(like(verification.value, '%"type":"authorization_code"%'));

    return candidateVerifications.filter((row) => {
      try {
        const parsed = JSON.parse(row.value) as {
          type?: unknown;
          userId?: unknown;
          query?: {
            client_id?: unknown;
          };
        };
        if (
          parsed.type !== "authorization_code" ||
          parsed.query?.client_id !== clientId
        ) {
          return false;
        }
        if (userId !== undefined && parsed.userId !== userId) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    });
  }

  beforeAll(() => {
    connection = createDatabaseConnection(getTestDatabaseUrl());
    const config: AuthConfig = {
      baseUrl,
      secret: authSecret,
      google: null,
      oauth: {
        frontendUrl,
        mcpResourceUrl,
        apiResourceUrl,
        cookieDomain: null,
        mcpAccessTokenExpiresIn: 600,
        apiAccessTokenExpiresIn: 60,
      },
    };
    auth = createAuth(connection.db, config);
    app = createApp({
      auth,
      authRateLimit: { enabled: false },
    });
  });

  afterAll(async () => {
    try {
      if (createdClientIds.length > 0) {
        const candidateVerifications = await connection.db
          .select({ id: verification.id, value: verification.value })
          .from(verification)
          .where(like(verification.value, '%"type":"authorization_code"%'));
        const testClientIdSet = new Set(createdClientIds);
        const ownedVerificationIds = candidateVerifications
          .filter((row) => {
            try {
              const parsed = JSON.parse(row.value) as {
                type?: unknown;
                query?: { client_id?: unknown };
              };
              return (
                parsed.type === "authorization_code" &&
                typeof parsed.query?.client_id === "string" &&
                testClientIdSet.has(parsed.query.client_id)
              );
            } catch {
              return false;
            }
          })
          .map((row) => row.id);
        if (ownedVerificationIds.length > 0) {
          await connection.db
            .delete(verification)
            .where(inArray(verification.id, ownedVerificationIds));
        }

        await connection.db
          .delete(oauthConsent)
          .where(inArray(oauthConsent.clientId, createdClientIds));
        await connection.db
          .delete(oauthClient)
          .where(inArray(oauthClient.clientId, createdClientIds));
      }
      if (createdResourceIdentifiers.length > 0) {
        await connection.db
          .delete(oauthResource)
          .where(inArray(oauthResource.identifier, createdResourceIdentifiers));
      }
      if (createdUserIds.length > 0) {
        await connection.db
          .delete(user)
          .where(inArray(user.id, createdUserIds));
      }
    } finally {
      await connection?.close();
    }
  });

  it("Test A: redirects unauthenticated authorization request to frontend sign-in with signed query and no consent or code", async () => {
    const ctx = await auth.$context;
    const clientId = `oauth-init-unauth-${randomUUID()}`;
    const redirectUri = "https://mcp-client.example.com/oauth/callback";
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        name: "Unauth Initiation Test Client",
        userId: null,
        redirectUris: [redirectUri],
        scopes: ["projects:read", "endpoints:read"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
      },
    });
    await ctx.adapter.create({
      model: "oauthClientResource",
      data: {
        clientId,
        resourceId: mcpResourceUrl,
      },
    });

    const codeChallenge = createS256CodeChallenge(
      "synthetic-pkce-verifier-unauth-test-1234567890",
    );

    const res = await request(app)
      .get("/api/auth/oauth2/authorize")
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state: "state-unauth-1",
        scope: "projects:read endpoints:read",
        resource: mcpResourceUrl,
      });

    expect(res.status).toBe(302);
    const location = res.headers.location;
    expect(location).toBeTypeOf("string");

    const redirectUrl = new URL(location);
    expect(`${redirectUrl.origin}${redirectUrl.pathname}`).toBe(
      `${frontendUrl}/sign-in`,
    );
    expect(redirectUrl.searchParams.get("client_id")).toBe(clientId);
    expect(redirectUrl.searchParams.get("redirect_uri")).toBe(redirectUri);
    expect(redirectUrl.searchParams.get("state")).toBe("state-unauth-1");
    expect(redirectUrl.searchParams.get("scope")).toBe(
      "projects:read endpoints:read",
    );
    expect(redirectUrl.searchParams.getAll("resource")).toEqual([
      mcpResourceUrl,
    ]);
    expect(redirectUrl.searchParams.get("sig")).toBeTruthy();
    expect(redirectUrl.searchParams.getAll("ba_param").length).toBeGreaterThan(0);
    expect(Number(redirectUrl.searchParams.get("exp"))).toBeGreaterThan(
      Math.floor(Date.now() / 1000),
    );

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(eq(oauthConsent.clientId, clientId));
    expect(consents).toHaveLength(0);

    const codes = await connection.db
      .select()
      .from(verification)
      .where(like(verification.value, `%${clientId}%`));
    expect(codes).toHaveLength(0);
  });

  it("Test B: redirects authenticated user without consent to /consent with signed query and no consent or code", async () => {
    const ctx = await auth.$context;
    const clientId = `oauth-init-auth-${randomUUID()}`;
    const redirectUri = "https://mcp-client.example.com/oauth/callback";
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        name: "Auth Initiation Test Client",
        userId: null,
        redirectUris: [redirectUri],
        scopes: ["projects:read", "endpoints:write"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
      },
    });
    await ctx.adapter.create({
      model: "oauthClientResource",
      data: {
        clientId,
        resourceId: mcpResourceUrl,
      },
    });

    const userEmail = `oauth-consent-init-${randomUUID()}@example.com`;
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", baseUrl)
      .send({
        name: "OAuth Init Test User",
        email: userEmail,
        password: "Password123!",
      });
    expect(signUpRes.status).toBe(200);
    if (signUpRes.body?.user?.id) {
      createdUserIds.push(signUpRes.body.user.id);
    }

    const cookieHeader = extractCookies(signUpRes);
    expect(cookieHeader).not.toBe("");

    const codeChallenge = createS256CodeChallenge(
      "synthetic-pkce-verifier-auth-test-1234567890",
    );

    const res = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", cookieHeader)
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state: "state-auth-1",
        scope: "projects:read endpoints:write",
        resource: mcpResourceUrl,
      });

    expect(res.status).toBe(302);
    const location = res.headers.location;
    expect(location).toBeTypeOf("string");

    const redirectUrl = new URL(location);
    expect(`${redirectUrl.origin}${redirectUrl.pathname}`).toBe(
      `${frontendUrl}/consent`,
    );
    expect(redirectUrl.searchParams.get("client_id")).toBe(clientId);
    expect(redirectUrl.searchParams.get("redirect_uri")).toBe(redirectUri);
    expect(redirectUrl.searchParams.get("state")).toBe("state-auth-1");
    expect(redirectUrl.searchParams.get("scope")).toBe(
      "projects:read endpoints:write",
    );
    expect(redirectUrl.searchParams.getAll("resource")).toEqual([
      mcpResourceUrl,
    ]);
    expect(redirectUrl.searchParams.get("sig")).toBeTruthy();
    expect(redirectUrl.searchParams.getAll("ba_param").length).toBeGreaterThan(0);
    expect(Number(redirectUrl.searchParams.get("exp"))).toBeGreaterThan(
      Math.floor(Date.now() / 1000),
    );

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(eq(oauthConsent.clientId, clientId));
    expect(consents).toHaveLength(0);

    const codes = await connection.db
      .select()
      .from(verification)
      .where(like(verification.value, `%${clientId}%`));
    expect(codes).toHaveLength(0);
  });

  it("Test C: rejects unauthenticated GET /api/auth/oauth2/public-client with 401 and exposes no client metadata", async () => {
    const ctx = await auth.$context;
    const clientId = `oauth-public-unauth-${randomUUID()}`;
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        name: "Private Unauth Test Client",
        uri: "https://unauth-client.example.com",
        userId: null,
        redirectUris: ["https://unauth-client.example.com/cb"],
        scopes: ["projects:read"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
      },
    });

    const res = await request(app)
      .get("/api/auth/oauth2/public-client")
      .query({ client_id: clientId });

    expect(res.status).toBe(401);
    expect(res.body?.client_id).toBeUndefined();
    expect(res.body?.client_name).toBeUndefined();
    expect(res.body?.client_uri).toBeUndefined();
  });

  it("Test D: returns safe public metadata for an authenticated active client without exposing secrets or tokens", async () => {
    const ctx = await auth.$context;
    const clientId = `oauth-public-active-${randomUUID()}`;
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        clientSecret: "synthetic-hashed-secret-must-not-leak",
        name: "ShadowAPI Test MCP Client",
        uri: "https://active-client.example.com",
        icon: "https://active-client.example.com/logo.png",
        tos: "https://active-client.example.com/tos",
        policy: "https://active-client.example.com/privacy",
        contacts: ["security@active-client.example.com"],
        userId: null,
        redirectUris: ["https://active-client.example.com/oauth/cb"],
        scopes: ["projects:read"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "client_secret_post",
        public: false,
        disabled: false,
      },
    });

    const userEmail = `oauth-public-meta-${randomUUID()}@example.com`;
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", baseUrl)
      .send({
        name: "Public Client Meta User",
        email: userEmail,
        password: "Password123!",
      });
    expect(signUpRes.status).toBe(200);
    if (signUpRes.body?.user?.id) {
      createdUserIds.push(signUpRes.body.user.id);
    }

    const cookieHeader = extractCookies(signUpRes);
    expect(cookieHeader).not.toBe("");

    const res = await request(app)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .query({ client_id: clientId });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      client_id: clientId,
      client_name: "ShadowAPI Test MCP Client",
      client_uri: "https://active-client.example.com",
      logo_uri: "https://active-client.example.com/logo.png",
      tos_uri: "https://active-client.example.com/tos",
      policy_uri: "https://active-client.example.com/privacy",
      contacts: ["security@active-client.example.com"],
    });
    expect(res.body).not.toHaveProperty("client_secret");
    expect(res.body).not.toHaveProperty("access_token");
    expect(res.body).not.toHaveProperty("refresh_token");
    expect(res.body).not.toHaveProperty("user_id");
    expect(res.body.redirect_uris).toEqual([]);
    expect(Object.keys(res.body as Record<string, unknown>).sort()).toEqual([
      "client_id",
      "client_name",
      "client_uri",
      "contacts",
      "logo_uri",
      "policy_uri",
      "redirect_uris",
      "tos_uri",
    ]);
  });

  it("Test E: returns 404 for unknown and disabled OAuth clients", async () => {
    const ctx = await auth.$context;
    const disabledClientId = `oauth-public-disabled-${randomUUID()}`;
    const unknownClientId = `oauth-public-unknown-${randomUUID()}`;
    createdClientIds.push(disabledClientId);

    const createdDisabled = await ctx.adapter.create<Record<string, unknown>>({
      model: "oauthClient",
      data: {
        clientId: disabledClientId,
        name: "Disabled Test Client",
        uri: "https://disabled-client.example.com",
        userId: null,
        redirectUris: ["https://disabled-client.example.com/cb"],
        scopes: ["projects:read"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: true,
      },
    });
    expect(createdDisabled.disabled).toBe(true);

    const userEmail = `oauth-public-notfound-${randomUUID()}@example.com`;
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", baseUrl)
      .send({
        name: "Public Client 404 User",
        email: userEmail,
        password: "Password123!",
      });
    expect(signUpRes.status).toBe(200);
    if (signUpRes.body?.user?.id) {
      createdUserIds.push(signUpRes.body.user.id);
    }

    const cookieHeader = extractCookies(signUpRes);
    expect(cookieHeader).not.toBe("");

    const unknownRes = await request(app)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .query({ client_id: unknownClientId });
    expect(unknownRes.status).toBe(404);
    expect(unknownRes.body).toMatchObject({
      error: "not_found",
    });

    const disabledRes = await request(app)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .query({ client_id: disabledClientId });
    expect(disabledRes.status).toBe(404);
    expect(disabledRes.body).toMatchObject({
      error: "not_found",
    });
  });

  it("Test F: approves a signed OAuth request, persists consent, and issues an authorization code", async () => {
    const ctx = await auth.$context;
    const clientId = `oauth-approve-${randomUUID()}`;
    const redirectUri = "https://mcp-client.example.com/oauth/callback";
    createdClientIds.push(clientId);

    await ctx.adapter.create({
      model: "oauthClient",
      data: {
        clientId,
        name: "Approval Test Client",
        userId: null,
        redirectUris: [redirectUri],
        scopes: ["projects:read", "endpoints:write"],
        grantTypes: ["authorization_code"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
        public: true,
        disabled: false,
      },
    });
    await ctx.adapter.create({
      model: "oauthClientResource",
      data: {
        clientId,
        resourceId: mcpResourceUrl,
      },
    });

    const userEmail = `oauth-approve-${randomUUID()}@example.com`;
    const signUpRes = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", frontendUrl)
      .send({
        name: "OAuth Approval Test User",
        email: userEmail,
        password: "Password123!",
      });
    expect(signUpRes.status).toBe(200);
    const testUserId = signUpRes.body?.user?.id as string | undefined;
    expect(testUserId).toBeTypeOf("string");
    createdUserIds.push(testUserId!);

    const cookieHeader = extractCookies(signUpRes);
    expect(cookieHeader).not.toBe("");

    const codeChallenge = createS256CodeChallenge(
      "synthetic-pkce-verifier-approve-test-1234567890",
    );

    const authorizeRes = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", cookieHeader)
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        state: "state-approve-1",
        scope: "projects:read endpoints:write",
        resource: mcpResourceUrl,
      });

    expect(authorizeRes.status).toBe(302);
    const consentLocation = authorizeRes.headers.location;
    expect(consentLocation).toBeTypeOf("string");

    const consentUrl = new URL(consentLocation);
    expect(`${consentUrl.origin}${consentUrl.pathname}`).toBe(
      `${frontendUrl}/consent`,
    );
    const signedOAuthQuery = consentUrl.search.slice(1);
    expect(signedOAuthQuery).not.toBe("");

    const consentRes = await request(app)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });

    expect(consentRes.status).toBe(200);
    expect(consentRes.body?.redirect).toBe(true);
    expect(consentRes.body?.url).toBeTypeOf("string");

    const callbackUrl = new URL(consentRes.body.url as string);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(redirectUri);
    const issuedCode = callbackUrl.searchParams.get("code");
    expect(issuedCode).toBeTypeOf("string");
    expect(issuedCode!.length).toBeGreaterThan(0);
    expect(callbackUrl.searchParams.get("state")).toBe("state-approve-1");
    expect(callbackUrl.searchParams.get("iss")).toBe(baseUrl);

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, testUserId!),
        ),
      );
    expect(consents).toHaveLength(1);
    expect(consents[0]?.referenceId).toBeNull();
    expect(consents[0]?.scopes).toEqual(["projects:read", "endpoints:write"]);
    expect(consents[0]?.resources).toEqual([mcpResourceUrl]);

    const candidateVerifications = await connection.db
      .select()
      .from(verification)
      .where(like(verification.value, '%"type":"authorization_code"%'));
    const matchingVerifications = candidateVerifications.filter((row) => {
      try {
        const parsed = JSON.parse(row.value) as {
          type?: unknown;
          userId?: unknown;
          query?: {
            client_id?: unknown;
            redirect_uri?: unknown;
          };
        };
        return (
          parsed.type === "authorization_code" &&
          parsed.userId === testUserId &&
          parsed.query?.client_id === clientId &&
          parsed.query?.redirect_uri === redirectUri
        );
      } catch {
        return false;
      }
    });

    expect(matchingVerifications).toHaveLength(1);
    const verificationRow = matchingVerifications[0]!;
    expect(verificationRow.identifier).not.toBe(issuedCode);
    expect(verificationRow.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const storedPayload = JSON.parse(verificationRow.value) as {
      type: string;
      userId: string;
      resource: string[];
      query: {
        client_id: string;
        redirect_uri: string;
        scope: string;
        state: string;
        resource: string | string[];
      };
    };
    expect(storedPayload.type).toBe("authorization_code");
    expect(storedPayload.userId).toBe(testUserId);
    expect(storedPayload.query.client_id).toBe(clientId);
    expect(storedPayload.query.redirect_uri).toBe(redirectUri);
    expect(storedPayload.query.scope).toBe("projects:read endpoints:write");
    expect(storedPayload.query.state).toBe("state-approve-1");
    expect(storedPayload.resource).toEqual([mcpResourceUrl]);
  });

  it("Test G: skips consent on repeat authorization with same or subset scopes and issues hashed authorization codes", async () => {
    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-repeat",
      name: "Repeat Authorization Test Client",
      scopes: ["projects:read", "endpoints:read"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-repeat");

    const { signedOAuthQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read endpoints:read",
      state: "state-repeat-initial",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-repeat-initial-1234567890",
      ),
    });

    const initialConsentRes = await request(app)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });
    expect(initialConsentRes.status).toBe(200);
    expect(initialConsentRes.body?.redirect).toBe(true);
    const initialCode = new URL(initialConsentRes.body.url as string).searchParams.get(
      "code",
    );
    expect(initialCode).toBeTypeOf("string");
    expect(initialCode!.length).toBeGreaterThan(0);

    const initialConsents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(initialConsents).toHaveLength(1);
    const originalConsent = initialConsents[0]!;
    expect(originalConsent.scopes).toEqual(["projects:read", "endpoints:read"]);
    expect(originalConsent.resources).toEqual([mcpResourceUrl]);

    // Repeat authorization with identical scopes
    const sameScopesRes = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", cookieHeader)
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: createS256CodeChallenge(
          "synthetic-pkce-verifier-repeat-same-1234567890",
        ),
        code_challenge_method: "S256",
        state: "state-repeat-same",
        scope: "projects:read endpoints:read",
        resource: mcpResourceUrl,
      });

    expect(sameScopesRes.status).toBe(302);
    const sameScopesUrl = new URL(sameScopesRes.headers.location as string);
    expect(`${sameScopesUrl.origin}${sameScopesUrl.pathname}`).toBe(redirectUri);
    expect(sameScopesUrl.searchParams.get("state")).toBe("state-repeat-same");
    expect(sameScopesUrl.searchParams.get("iss")).toBe(baseUrl);
    const sameScopesCode = sameScopesUrl.searchParams.get("code");
    expect(sameScopesCode).toBeTypeOf("string");
    expect(sameScopesCode!.length).toBeGreaterThan(0);

    // Repeat authorization with a subset of previously approved scopes
    const subsetScopesRes = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", cookieHeader)
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: createS256CodeChallenge(
          "synthetic-pkce-verifier-repeat-subset-1234567890",
        ),
        code_challenge_method: "S256",
        state: "state-repeat-subset",
        scope: "projects:read",
        resource: mcpResourceUrl,
      });

    expect(subsetScopesRes.status).toBe(302);
    const subsetScopesUrl = new URL(subsetScopesRes.headers.location as string);
    expect(`${subsetScopesUrl.origin}${subsetScopesUrl.pathname}`).toBe(
      redirectUri,
    );
    expect(subsetScopesUrl.searchParams.get("state")).toBe("state-repeat-subset");
    expect(subsetScopesUrl.searchParams.get("iss")).toBe(baseUrl);
    const subsetScopesCode = subsetScopesUrl.searchParams.get("code");
    expect(subsetScopesCode).toBeTypeOf("string");
    expect(subsetScopesCode!.length).toBeGreaterThan(0);

    // Database assertions: consent row unchanged, 3 hashed auth code records
    const finalConsents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(finalConsents).toHaveLength(1);
    expect(finalConsents[0]!.id).toBe(originalConsent.id);
    expect(finalConsents[0]!.scopes).toEqual(originalConsent.scopes);
    expect(finalConsents[0]!.resources).toEqual(originalConsent.resources);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(3);

    const issuedCodes = [initialCode!, sameScopesCode!, subsetScopesCode!];
    for (const row of codeVerifications) {
      expect(issuedCodes).not.toContain(row.identifier);
      expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now());
    }
    const storedStates = codeVerifications
      .map((row) => {
        const parsed = JSON.parse(row.value) as { query?: { state?: string } };
        return parsed.query?.state;
      })
      .sort();
    expect(storedStates).toEqual([
      "state-repeat-initial",
      "state-repeat-same",
      "state-repeat-subset",
    ]);
  });

  it("Test H: requires renewed consent on scope escalation and updates the existing consent row in place", async () => {
    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-escalate",
      name: "Scope Escalation Test Client",
      scopes: ["projects:read", "endpoints:write"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-escalate");

    // 1. Initial consent for projects:read
    const { signedOAuthQuery: initialQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read",
      state: "state-escalate-1",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-escalate-1-1234567890",
      ),
    });

    const initialConsentRes = await request(app)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: initialQuery,
      });
    expect(initialConsentRes.status).toBe(200);
    expect(initialConsentRes.body?.redirect).toBe(true);

    const consentsBeforeEscalation = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consentsBeforeEscalation).toHaveLength(1);
    const originalConsent = consentsBeforeEscalation[0]!;
    expect(originalConsent.scopes).toEqual(["projects:read"]);
    expect(originalConsent.resources).toEqual([mcpResourceUrl]);

    // 2. Initiate authorization with escalated scopes
    const { signedOAuthQuery: escalatedQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read endpoints:write",
      state: "state-escalate-2",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-escalate-2-1234567890",
      ),
    });

    // Before approval, existing consent row must remain unchanged
    const consentsPendingApproval = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consentsPendingApproval).toHaveLength(1);
    expect(consentsPendingApproval[0]!.id).toBe(originalConsent.id);
    expect(consentsPendingApproval[0]!.scopes).toEqual(["projects:read"]);
    expect(consentsPendingApproval[0]!.resources).toEqual([mcpResourceUrl]);

    // 3. Submit approval for escalated scopes
    const escalatedConsentRes = await request(app)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: escalatedQuery,
      });
    expect(escalatedConsentRes.status).toBe(200);
    expect(escalatedConsentRes.body?.redirect).toBe(true);
    expect(escalatedConsentRes.body?.url).toBeTypeOf("string");

    const callbackUrl = new URL(escalatedConsentRes.body.url as string);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(redirectUri);
    const escalatedCode = callbackUrl.searchParams.get("code");
    expect(escalatedCode).toBeTypeOf("string");
    expect(escalatedCode!.length).toBeGreaterThan(0);
    expect(callbackUrl.searchParams.get("state")).toBe("state-escalate-2");
    expect(callbackUrl.searchParams.get("iss")).toBe(baseUrl);

    // 4. Verify in-place consent update and authorization code record
    const consentsAfterApproval = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consentsAfterApproval).toHaveLength(1);
    expect(consentsAfterApproval[0]!.id).toBe(originalConsent.id);
    expect(consentsAfterApproval[0]!.scopes).toEqual([
      "projects:read",
      "endpoints:write",
    ]);
    expect(consentsAfterApproval[0]!.resources).toEqual([mcpResourceUrl]);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(2);
    const escalatedVerification = codeVerifications.find((row) => {
      const parsed = JSON.parse(row.value) as { query?: { state?: string } };
      return parsed.query?.state === "state-escalate-2";
    });
    expect(escalatedVerification).toBeDefined();
    expect(escalatedVerification!.identifier).not.toBe(escalatedCode);

    const parsedPayload = JSON.parse(escalatedVerification!.value) as {
      type: string;
      userId: string;
      resource: string[];
      query: {
        client_id: string;
        redirect_uri: string;
        scope: string;
        state: string;
      };
    };
    expect(parsedPayload.type).toBe("authorization_code");
    expect(parsedPayload.userId).toBe(userId);
    expect(parsedPayload.resource).toEqual([mcpResourceUrl]);
    expect(parsedPayload.query.client_id).toBe(clientId);
    expect(parsedPayload.query.redirect_uri).toBe(redirectUri);
    expect(parsedPayload.query.scope).toBe("projects:read endpoints:write");
    expect(parsedPayload.query.state).toBe("state-escalate-2");
  });

  it("Test I: denies consent without creating consent row or authorization code", async () => {
    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-deny",
      name: "Consent Denial Test Client",
      scopes: ["projects:read"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-deny");

    const { signedOAuthQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read",
      state: "state-deny-1",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-deny-1234567890",
      ),
    });

    const denyRes = await request(app)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: false,
        oauth_query: signedOAuthQuery,
      });

    expect(denyRes.status).toBe(200);
    expect(denyRes.body?.redirect).toBe(true);
    expect(denyRes.body?.url).toBeTypeOf("string");

    const callbackUrl = new URL(denyRes.body.url as string);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(redirectUri);
    expect(callbackUrl.searchParams.get("error")).toBe("access_denied");
    expect(callbackUrl.searchParams.get("state")).toBe("state-deny-1");
    expect(callbackUrl.searchParams.get("code")).toBeNull();

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consents).toHaveLength(0);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(0);
  });

  it("Test J: rejects missing, tampered, expired, malformed, and duplicate-parameter signed OAuth queries with 400 and no DB side effects", async () => {
    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-query-val",
      name: "Signed Query Validation Test Client",
      scopes: ["projects:read", "endpoints:write"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-query-val");

    const { signedOAuthQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read",
      state: "state-query-val-1",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-query-val-1234567890",
      ),
    });

    const parsedOriginal = new URLSearchParams(signedOAuthQuery);
    const originalSig = parsedOriginal.get("sig")!;
    expect(originalSig).toBeTruthy();

    const tamperedParams = new URLSearchParams(signedOAuthQuery);
    tamperedParams.set("scope", "projects:read endpoints:write");

    const expiredQuery = await createExpiredSignedOAuthQuery(
      signedOAuthQuery,
      authSecret,
    );

    const invalidCases: Array<{
      name: string;
      body: Record<string, unknown>;
      expectedError: "invalid_request" | "invalid_signature";
    }> = [
      {
        name: "missing oauth_query",
        body: { accept: true },
        expectedError: "invalid_request",
      },
      {
        name: "tampered signed query",
        body: { accept: true, oauth_query: tamperedParams.toString() },
        expectedError: "invalid_signature",
      },
      {
        name: "expired signed query",
        body: { accept: true, oauth_query: expiredQuery },
        expectedError: "invalid_signature",
      },
      {
        name: "malformed signed query",
        body: { accept: true, oauth_query: "not-a-valid-signed-query" },
        expectedError: "invalid_signature",
      },
      {
        name: "duplicate sig",
        body: {
          accept: true,
          oauth_query: `${signedOAuthQuery}&sig=${encodeURIComponent(originalSig)}`,
        },
        expectedError: "invalid_signature",
      },
      {
        name: "duplicate client_id",
        body: {
          accept: true,
          oauth_query: `${signedOAuthQuery}&client_id=other-client-id`,
        },
        expectedError: "invalid_signature",
      },
      {
        name: "duplicate redirect_uri",
        body: {
          accept: true,
          oauth_query: `${signedOAuthQuery}&redirect_uri=${encodeURIComponent("https://attacker.example.com/cb")}`,
        },
        expectedError: "invalid_signature",
      },
      {
        name: "duplicate exp",
        body: {
          accept: true,
          oauth_query: `${signedOAuthQuery}&exp=9999999999`,
        },
        expectedError: "invalid_signature",
      },
    ];

    for (const testCase of invalidCases) {
      const res = await request(app)
        .post("/api/auth/oauth2/consent")
        .set("Cookie", cookieHeader)
        .set("Origin", frontendUrl)
        .set("Content-Type", "application/json")
        .send(testCase.body);

      expect(res.status, testCase.name).toBe(400);
      expect(res.body?.error, testCase.name).toBe(testCase.expectedError);
    }

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consents).toHaveLength(0);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(0);
  });

  it("Test K: rejects unregistered redirect_uri to internal API error URL without redirecting to attacker URI", async () => {
    const { clientId } = await createTestClient({
      prefix: "oauth-bad-redirect",
      name: "Invalid Redirect URI Test Client",
      redirectUri: "https://mcp-client.example.com/oauth/callback",
      scopes: ["projects:read"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-bad-redirect");
    const attackerRedirectUri = "https://attacker.example.com/steal-code";

    const res = await request(app)
      .get("/api/auth/oauth2/authorize")
      .set("Cookie", cookieHeader)
      .query({
        response_type: "code",
        client_id: clientId,
        redirect_uri: attackerRedirectUri,
        code_challenge: createS256CodeChallenge(
          "synthetic-pkce-verifier-bad-redirect-1234567890",
        ),
        code_challenge_method: "S256",
        state: "state-bad-redirect-1",
        scope: "projects:read",
        resource: mcpResourceUrl,
      });

    expect(res.status).toBe(302);
    const location = res.headers.location;
    expect(location).toBeTypeOf("string");

    const errorUrl = new URL(location);
    expect(`${errorUrl.origin}${errorUrl.pathname}`).toBe(
      `${baseUrl}/api/auth/error`,
    );
    expect(errorUrl.origin).not.toBe("https://attacker.example.com");
    expect(errorUrl.searchParams.get("error")).toBe("invalid_redirect");

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consents).toHaveLength(0);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(0);
  });

  it("Test L: enforces Origin and CSRF protection on consent endpoint for missing and untrusted origins", async () => {
    const originAuth = createAuth(connection.db, {
      baseUrl,
      secret: authSecret,
      google: null,
      oauth: {
        frontendUrl,
        mcpResourceUrl,
        apiResourceUrl,
        cookieDomain: null,
        mcpAccessTokenExpiresIn: 600,
        apiAccessTokenExpiresIn: 60,
      },
    });
    // Better Auth defaults skipOriginCheck=true when NODE_ENV=test; disable
    // that test-only bypass on this local instance to exercise real Origin/CSRF checks.
    const originCtx = await originAuth.$context;
    originCtx.skipOriginCheck = false;
    const originApp = createApp({
      auth: originAuth,
      authRateLimit: { enabled: false },
    });

    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-origin",
      name: "Origin Protection Test Client",
      scopes: ["projects:read"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-origin");

    const { signedOAuthQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read",
      state: "state-origin-1",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-origin-1234567890",
      ),
    });

    const missingOriginRes = await request(originApp)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });

    expect(missingOriginRes.status).toBe(403);
    expect(missingOriginRes.body?.code).toBe("MISSING_OR_NULL_ORIGIN");

    const untrustedOriginRes = await request(originApp)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", "https://evil.example.com")
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });

    expect(untrustedOriginRes.status).toBe(403);
    expect(untrustedOriginRes.body?.code).toBe("INVALID_ORIGIN");

    const consents = await connection.db
      .select()
      .from(oauthConsent)
      .where(
        and(
          eq(oauthConsent.clientId, clientId),
          eq(oauthConsent.userId, userId),
        ),
      );
    expect(consents).toHaveLength(0);

    const codeVerifications = await findAuthorizationCodeVerifications(
      clientId,
      userId,
    );
    expect(codeVerifications).toHaveLength(0);
  });

  it("Test M: enforces signed proxy IP HMAC protection before Better Auth handlers on public-client and consent endpoints", async () => {
    const proxyIpSecret = "test-proxy-ip-hmac-secret-at-least-32-bytes!";
    const fixedNowMs = 1_700_000_000_000;
    const prodLikeApp = createApp({
      auth,
      trustProxy: false,
      authRateLimit: { enabled: false },
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: proxyIpSecret,
        now: () => fixedNowMs,
      },
    });

    const { clientId, redirectUri } = await createTestClient({
      prefix: "oauth-hmac",
      name: "Proxy IP HMAC Test Client",
      scopes: ["projects:read"],
    });
    const { userId, cookieHeader } = await signUpTestUser("oauth-hmac");

    const { signedOAuthQuery } = await initiateConsentRedirect({
      cookieHeader,
      clientId,
      redirectUri,
      scope: "projects:read",
      state: "state-hmac-1",
      codeChallenge: createS256CodeChallenge(
        "synthetic-pkce-verifier-hmac-1234567890",
      ),
    });

    // A. Public-client metadata endpoint
    const unsignedMetaRes = await request(prodLikeApp)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .query({ client_id: clientId });
    expect(unsignedMetaRes.status).toBe(403);
    expect(unsignedMetaRes.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });

    const spoofedMetaRes = await request(prodLikeApp)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .set("X-Forwarded-For", "198.51.100.77")
      .set(VERIFIED_CLIENT_IP_HEADER, "198.51.100.99")
      .query({ client_id: clientId });
    expect(spoofedMetaRes.status).toBe(403);
    expect(spoofedMetaRes.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });

    const signedMeta = signClientIpRequest({
      ip: "203.0.113.42",
      method: "GET",
      pathname: "/api/auth/oauth2/public-client",
      secret: proxyIpSecret,
      nowMs: fixedNowMs,
    });
    expect(signedMeta.ok).toBe(true);
    if (!signedMeta.ok) throw new Error("expected signed GET headers");

    const validMetaRes = await request(prodLikeApp)
      .get("/api/auth/oauth2/public-client")
      .set("Cookie", cookieHeader)
      .set({ ...signedMeta.headers })
      .query({ client_id: clientId });
    expect(validMetaRes.status).toBe(200);
    expect(validMetaRes.body).toMatchObject({
      client_id: clientId,
      client_name: "Proxy IP HMAC Test Client",
    });

    // B. Consent endpoint
    const unsignedConsentRes = await request(prodLikeApp)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });
    expect(unsignedConsentRes.status).toBe(403);
    expect(unsignedConsentRes.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });

    const spoofedConsentRes = await request(prodLikeApp)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("X-Forwarded-For", "198.51.100.77")
      .set(VERIFIED_CLIENT_IP_HEADER, "198.51.100.99")
      .set("Content-Type", "application/json")
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });
    expect(spoofedConsentRes.status).toBe(403);
    expect(spoofedConsentRes.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });

    // Verify rejected requests did not reach Better Auth consent handler
    expect(
      await connection.db
        .select()
        .from(oauthConsent)
        .where(
          and(
            eq(oauthConsent.clientId, clientId),
            eq(oauthConsent.userId, userId),
          ),
        ),
    ).toHaveLength(0);
    expect(
      await findAuthorizationCodeVerifications(clientId, userId),
    ).toHaveLength(0);

    const signedConsent = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/oauth2/consent",
      secret: proxyIpSecret,
      nowMs: fixedNowMs,
    });
    expect(signedConsent.ok).toBe(true);
    if (!signedConsent.ok) throw new Error("expected signed POST headers");

    const validConsentRes = await request(prodLikeApp)
      .post("/api/auth/oauth2/consent")
      .set("Cookie", cookieHeader)
      .set("Origin", frontendUrl)
      .set("Content-Type", "application/json")
      .set({ ...signedConsent.headers })
      .send({
        accept: true,
        oauth_query: signedOAuthQuery,
      });
    expect(validConsentRes.status).toBe(200);
    expect(validConsentRes.body?.redirect).toBe(true);
    const callbackUrl = new URL(validConsentRes.body.url as string);
    expect(`${callbackUrl.origin}${callbackUrl.pathname}`).toBe(redirectUri);
    expect(callbackUrl.searchParams.get("code")).toBeTruthy();

    expect(
      await connection.db
        .select()
        .from(oauthConsent)
        .where(
          and(
            eq(oauthConsent.clientId, clientId),
            eq(oauthConsent.userId, userId),
          ),
        ),
    ).toHaveLength(1);
    expect(
      await findAuthorizationCodeVerifications(clientId, userId),
    ).toHaveLength(1);
  });
});
