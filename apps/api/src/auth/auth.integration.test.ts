import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "../app.js";
import { createAuth } from "./auth.js";
import { signClientIpRequest } from "./client-ip-signature.js";
import { requireAuth } from "./middleware.js";
import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import { account, session, user } from "../db/schema.js";

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

function extractCookies(res: request.Response): string {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return "";
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  return cookies.map((c) => c.split(";")[0].trim()).join("; ");
}

function extractCookieValue(res: request.Response, cookieName: string): string | undefined {
  const setCookie = res.headers["set-cookie"];
  if (!setCookie) return undefined;
  const cookies = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const c of cookies) {
    const [nameVal] = c.split(";");
    const [name, ...valParts] = nameVal.split("=");
    if (name.trim() === cookieName) {
      return valParts.join("=").trim();
    }
  }
  return undefined;
}

describeWithDatabase("Better Auth PostgreSQL Integration", () => {
  let connection: DatabaseConnection;
  let app: ReturnType<typeof createApp>;
  let testUserId: string;
  const testEmail = `integration-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const testPassword = "Password123!";
  const testName = "Integration Test User";
  let registrationCookieHeader = "";
  let registrationToken: string | undefined;
  let signInCookieHeader = "";

  beforeAll(() => {
    // 1. Obtain test DB URL via getTestDatabaseUrl() to enforce safety guards
    const url = getTestDatabaseUrl();

    // 2. Create single database connection pool for the suite
    connection = createDatabaseConnection(url);

    // 3. Create Better Auth backed by PostgreSQL with a test-only secret
    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-integration-tests-only-32chars",
      google: null,
    });

    // 4. Create Express application via dependency injection
    app = createApp({ auth });

    // 5. Register test-only protected endpoint using requireAuth
    app.get("/test/protected", requireAuth(auth), (req, res) => {
      res.status(200).json({
        message: "Access granted",
        user: req.user,
      });
    });
  });

  afterAll(async () => {
    try {
      if (connection) {
        // Delete only the test user created by this suite
        const deletedUsers = await connection.db
          .delete(user)
          .where(eq(user.email, testEmail))
          .returning({ id: user.id });

        if (deletedUsers.length > 0) {
          const deletedId = deletedUsers[0].id;

          // Verify cascading foreign-key deletion in PostgreSQL
          const remainingAccounts = await connection.db
            .select()
            .from(account)
            .where(eq(account.userId, deletedId));

          const remainingSessions = await connection.db
            .select()
            .from(session)
            .where(eq(session.userId, deletedId));

          expect(remainingAccounts).toHaveLength(0);
          expect(remainingSessions).toHaveLength(0);
        }
      }
    } finally {
      // Ensure the database pool is always closed
      await connection?.close();
    }
  });

  it("1. registers a new user with email and password (POST /api/auth/sign-up/email)", async () => {
    const response = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", "http://localhost:3000")
      .send({
        name: testName,
        email: testEmail,
        password: testPassword,
      });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("user");
    expect(response.body.user.email).toBe(testEmail);
    expect(response.body.user.name).toBe(testName);

    testUserId = response.body.user.id;
    expect(testUserId).toBeDefined();

    expect(response.body).toHaveProperty("token");
    registrationToken = response.body.token;
    expect(registrationToken).toBeDefined();

    // Verify session cookie was issued in the registration response
    const token = extractCookieValue(response, "better-auth.session_token");
    expect(token).toBeDefined();

    // Preserve registration cookie header separately
    registrationCookieHeader = extractCookies(response);
    expect(registrationCookieHeader).toContain("better-auth.session_token=");
  });

  it("2. persists user and account records in PostgreSQL", async () => {
    // Verify user in PostgreSQL
    const [persistedUser] = await connection.db
      .select()
      .from(user)
      .where(eq(user.id, testUserId));

    expect(persistedUser).toBeDefined();
    expect(persistedUser.email).toBe(testEmail);
    expect(persistedUser.name).toBe(testName);
    expect(persistedUser.createdAt).toBeInstanceOf(Date);

    // Verify account in PostgreSQL
    const persistedAccounts = await connection.db
      .select()
      .from(account)
      .where(eq(account.userId, testUserId));

    expect(persistedAccounts).toHaveLength(1);
    expect(persistedAccounts[0].providerId).toBe("credential");
    expect(persistedAccounts[0].password).toBeDefined();
    expect(persistedAccounts[0].password).not.toBe(testPassword); // Must be securely hashed
  });

  it("3. persists active session record in PostgreSQL immediately after registration", async () => {
    const persistedSessions = await connection.db
      .select()
      .from(session)
      .where(eq(session.userId, testUserId));

    expect(persistedSessions).toHaveLength(1);
    const registrationSession = persistedSessions[0];
    expect(registrationSession.userId).toBe(testUserId);
    expect(registrationSession.token).toBe(registrationToken);
    expect(registrationSession.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("4. retrieves authenticated user and session using registration cookie (GET /api/auth/get-session)", async () => {
    const response = await request(app)
      .get("/api/auth/get-session")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", registrationCookieHeader);

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("user");
    expect(response.body).toHaveProperty("session");
    expect(response.body.user.email).toBe(testEmail);
    expect(response.body.user.id).toBe(testUserId);
    expect(response.body.session.userId).toBe(testUserId);
    expect(response.body.session.token).toBe(registrationToken);
  });

  it("5. grants access to protected endpoint using registration cookie", async () => {
    const response = await request(app)
      .get("/test/protected")
      .set("Cookie", registrationCookieHeader);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: "Access granted",
      user: expect.objectContaining({
        id: testUserId,
        email: testEmail,
        name: testName,
      }),
    });
  });

  it("6. performs separate sign-in with registered credentials (POST /api/auth/sign-in/email)", async () => {
    const response = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", "http://localhost:3000")
      .send({
        email: testEmail,
        password: testPassword,
      });

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("user");
    expect(response.body.user.email).toBe(testEmail);
    expect(response.body.user.id).toBe(testUserId);

    const signInToken = extractCookieValue(response, "better-auth.session_token");
    expect(signInToken).toBeDefined();
    expect(signInToken).not.toBe(registrationToken);

    // Preserve sign-in session cookie header separately
    signInCookieHeader = extractCookies(response);
    expect(signInCookieHeader).toContain("better-auth.session_token=");
    expect(signInCookieHeader).not.toBe(registrationCookieHeader);
  });

  it("7. persists second session record in PostgreSQL following explicit sign-in", async () => {
    const persistedSessions = await connection.db
      .select()
      .from(session)
      .where(eq(session.userId, testUserId));

    expect(persistedSessions).toHaveLength(2);
  });

  it("8. retrieves authenticated user and session using sign-in cookie (GET /api/auth/get-session)", async () => {
    const response = await request(app)
      .get("/api/auth/get-session")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", signInCookieHeader);

    expect(response.status).toBe(200);
    expect(response.body).toHaveProperty("user");
    expect(response.body).toHaveProperty("session");
    expect(response.body.user.email).toBe(testEmail);
    expect(response.body.user.id).toBe(testUserId);
    expect(response.body.session.userId).toBe(testUserId);
  });

  it("9. grants access to protected endpoint using sign-in cookie", async () => {
    const response = await request(app)
      .get("/test/protected")
      .set("Cookie", signInCookieHeader);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      message: "Access granted",
      user: expect.objectContaining({
        id: testUserId,
        email: testEmail,
        name: testName,
      }),
    });
  });

  it("10. rejects access to protected endpoint without session cookie (HTTP 401)", async () => {
    const response = await request(app).get("/test/protected");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });
  });

  it("11. rejects access to protected endpoint with invalid session cookie (HTTP 401)", async () => {
    const response = await request(app)
      .get("/test/protected")
      .set("Cookie", "better-auth.session_token=invalid-non-existent-session-token");

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });
  });

  it("12. signs out and invalidates the session (POST /api/auth/sign-out)", async () => {
    const response = await request(app)
      .post("/api/auth/sign-out")
      .set("Origin", "http://localhost:3000")
      .set("Cookie", signInCookieHeader);

    expect(response.status).toBe(200);
  });

  it("13. rejects access to protected endpoint when reusing invalidated session cookie (HTTP 401)", async () => {
    const response = await request(app)
      .get("/test/protected")
      .set("Cookie", signInCookieHeader);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: "Unauthorized",
      message: "Authentication required",
    });
  });

  it("14. persists verified signed client IP in PostgreSQL session.ipAddress and ignores spoofed headers", async () => {
    const signingSecret = "integration-client-ip-secret-32-bytes!";
    const fixedNowMs = 1_700_000_000_000;
    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-integration-tests-only-32chars",
      google: null,
    });
    const signedApp = createApp({
      auth,
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: signingSecret,
        now: () => fixedNowMs,
      },
    });

    const signed = signClientIpRequest({
      ip: "203.0.113.88",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: signingSecret,
      nowMs: fixedNowMs,
    });
    if (!signed.ok) throw new Error("expected signature");

    const response = await request(signedApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", "http://localhost:3000")
      .set("X-Forwarded-For", "198.51.100.77")
      .set("x-shadowapi-verified-ip", "198.51.100.99")
      .set({ ...signed.headers })
      .send({
        email: testEmail,
        password: testPassword,
      });

    expect(response.status).toBe(200);
    const signedToken = response.body.token as string | undefined;
    expect(signedToken).toBeDefined();

    const [persistedSession] = await connection.db
      .select()
      .from(session)
      .where(eq(session.token, signedToken!));

    expect(persistedSession).toBeDefined();
    expect(persistedSession?.ipAddress).toBe("203.0.113.88");

    // Also verify the initial local unsigned registration session recorded socket IP 127.0.0.1.
    const [localSession] = await connection.db
      .select()
      .from(session)
      .where(eq(session.token, registrationToken!));
    expect(localSession?.ipAddress).toBe("127.0.0.1");
  });

  it("serves OAuth authorization server metadata on root /.well-known/oauth-authorization-server (GET, HEAD, 405 on POST)", async () => {
    const getRes = await request(app).get(
      "/.well-known/oauth-authorization-server",
    );
    expect(getRes.status).toBe(200);
    expect(getRes.headers["content-type"]).toContain("application/json");
    expect(getRes.body.issuer).toBe("http://localhost:3000");
    expect(getRes.body.authorization_endpoint).toBe(
      "http://localhost:3000/api/auth/oauth2/authorize",
    );
    expect(getRes.body.token_endpoint).toBe(
      "http://localhost:3000/api/auth/oauth2/token",
    );
    expect(getRes.body.revocation_endpoint).toBe(
      "http://localhost:3000/api/auth/oauth2/revoke",
    );
    expect(getRes.body.introspection_endpoint).toBe(
      "http://localhost:3000/api/auth/oauth2/introspect",
    );
    expect(getRes.body.jwks_uri).toBe(
      "http://localhost:3000/api/auth/jwks",
    );
    expect(getRes.body.client_id_metadata_document_supported).toBe(true);
    expect(getRes.body.registration_endpoint).toBeUndefined();

    const headRes = await request(app).head(
      "/.well-known/oauth-authorization-server",
    );
    expect(headRes.status).toBe(200);

    const postRes = await request(app).post(
      "/.well-known/oauth-authorization-server",
    );
    expect(postRes.status).toBe(405);
  });

  it("exposes EdDSA/Ed25519 JWKS at /api/auth/jwks and disables /api/auth/token", async () => {
    const jwksRes = await request(app).get("/api/auth/jwks");
    expect(jwksRes.status).toBe(200);
    expect(Array.isArray(jwksRes.body.keys)).toBe(true);
    expect(jwksRes.body.keys.length).toBeGreaterThanOrEqual(1);
    expect(jwksRes.body.keys[0]).toMatchObject({
      alg: "EdDSA",
      crv: "Ed25519",
      kty: "OKP",
    });
    expect(typeof jwksRes.body.keys[0].kid).toBe("string");

    // Disabled /api/auth/token must not mint session JWTs
    const tokenRes = await request(app)
      .get("/api/auth/token")
      .set("Cookie", signInCookieHeader);
    expect(tokenRes.status).toBe(404);
  });

  it("keeps POST /api/auth/oauth2/token active with OAuth error responses despite disabledPaths: ['/token']", async () => {
    const res = await request(app)
      .post("/api/auth/oauth2/token")
      .type("form")
      .send({ grant_type: "unsupported_test_grant" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({
      error: "unsupported_grant_type",
    });
  });

  it("enforces production IP gate on /api/auth/oauth2/consent while keeping root discovery accessible and ignoring spoofed X-Forwarded-For", async () => {
    const prodAuth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-integration-tests-only-32chars",
      google: null,
    });

    const prodApp = createApp({
      auth: prodAuth,
      trustProxy: false,
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: "production-ip-signing-secret-at-least-32-bytes!!",
      },
    });

    // 1. Browser-proxied consent route requires HMAC headers in production
    const consentRes = await request(prodApp)
      .post("/api/auth/oauth2/consent")
      .send({ accept: true });
    expect(consentRes.status).toBe(403);
    expect(consentRes.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });

    // 2. Root OAuth discovery remains accessible without HMAC headers
    const discoveryRes1 = await request(prodApp)
      .get("/.well-known/oauth-authorization-server")
      .set("X-Forwarded-For", "198.51.100.77");
    expect(discoveryRes1.status).toBe(200);
    const remaining1 = Number(discoveryRes1.headers["ratelimit-remaining"]);

    // 3. Spoofed X-Forwarded-For does not create a separate IP bucket when trustProxy is false
    const discoveryRes2 = await request(prodApp)
      .get("/.well-known/oauth-authorization-server")
      .set("X-Forwarded-For", "203.0.113.99");
    expect(discoveryRes2.status).toBe(200);
    const remaining2 = Number(discoveryRes2.headers["ratelimit-remaining"]);

    expect(remaining2).toBe(remaining1 - 1);
  });

  it("initiates Google social sign-in with redirect_uri derived from FRONTEND_URL rather than BETTER_AUTH_URL", async () => {
    const googleAuth = createAuth(connection.db, {
      baseUrl: "https://api.example.com",
      secret: "test-auth-secret-for-integration-tests-only-32chars",
      google: {
        clientId: "google-test-client-id",
        clientSecret: "google-test-client-secret",
      },
      oauth: {
        frontendUrl: "https://app.example.com",
        mcpResourceUrl: "https://mcp.example.com",
        apiResourceUrl: "https://api.example.com",
        cookieDomain: ".example.com",
        mcpAccessTokenExpiresIn: 600,
        apiAccessTokenExpiresIn: 60,
      },
    });

    const googleApp = createApp({ auth: googleAuth });

    const res = await request(googleApp)
      .post("/api/auth/sign-in/social")
      .set("Origin", "https://app.example.com")
      .send({
        provider: "google",
        callbackURL: "https://app.example.com/dashboard",
        errorCallbackURL: "https://app.example.com/sign-in",
      });

    expect(res.status).toBe(200);
    expect(res.body.redirect).toBe(true);
    expect(typeof res.body.url).toBe("string");

    const googleAuthUrl = new URL(res.body.url as string);
    expect(googleAuthUrl.origin).toBe("https://accounts.google.com");
    expect(googleAuthUrl.pathname).toBe("/o/oauth2/v2/auth");
    expect(googleAuthUrl.searchParams.get("client_id")).toBe(
      "google-test-client-id",
    );
    expect(googleAuthUrl.searchParams.get("redirect_uri")).toBe(
      "https://app.example.com/api/auth/callback/google",
    );
    expect(res.headers["set-cookie"]).toBeDefined();
  });
});

describeWithDatabase("Password change security", () => {
  let connection: DatabaseConnection;
  const changeEmail = `password-change-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const originalPassword = "OriginalPassword123!";
  const newPassword = "UpdatedPassword456!";

  beforeAll(() => {
    connection = createDatabaseConnection(getTestDatabaseUrl());
  });

  afterAll(async () => {
    try {
      await connection?.db.delete(user).where(eq(user.email, changeEmail));
    } finally {
      await connection?.close();
    }
  });

  it("rejects unauthenticated and wrong-password changes, then revokes other sessions and accepts only the new password", async () => {
    const auth = createAuth(connection.db, {
      baseUrl: "http://localhost:3000",
      secret: "test-auth-secret-for-password-change-suite-32chars",
      google: null,
    });
    const app = createApp({ auth });
    app.get("/test/protected", requireAuth(auth), (req, res) => {
      res.status(200).json({ userId: req.user?.id });
    });

    const signUpRes = await request(app).post("/api/auth/sign-up/email").send({
      email: changeEmail,
      password: originalPassword,
      name: "Password Change User",
    });
    expect(signUpRes.status).toBe(200);
    const firstSessionCookie = extractCookies(signUpRes);

    const signInRes = await request(app).post("/api/auth/sign-in/email").send({
      email: changeEmail,
      password: originalPassword,
    });
    expect(signInRes.status).toBe(200);
    const secondSessionCookie = extractCookies(signInRes);

    // Unauthenticated password change is rejected.
    const unauthRes = await request(app).post("/api/auth/change-password").send({
      currentPassword: originalPassword,
      newPassword,
    });
    expect(unauthRes.status).toBe(401);

    // A wrong current password is rejected and does not change credentials.
    const wrongRes = await request(app)
      .post("/api/auth/change-password")
      .set("Cookie", firstSessionCookie)
      .send({ currentPassword: "WrongPassword123!", newPassword });
    expect(wrongRes.status).toBe(400);

    // Valid change with revokeOtherSessions invalidates the other session only.
    const changeRes = await request(app)
      .post("/api/auth/change-password")
      .set("Cookie", firstSessionCookie)
      .send({
        currentPassword: originalPassword,
        newPassword,
        revokeOtherSessions: true,
      });
    expect(changeRes.status).toBe(200);

    // Better Auth may rotate the current session cookie on password change.
    const currentSessionCookie =
      extractCookies(changeRes) || firstSessionCookie;
    const currentSessionRes = await request(app)
      .get("/test/protected")
      .set("Cookie", currentSessionCookie);
    expect(currentSessionRes.status).toBe(200);

    const revokedSessionRes = await request(app)
      .get("/test/protected")
      .set("Cookie", secondSessionCookie);
    expect(revokedSessionRes.status).toBe(401);

    // The old password no longer signs in; the new password does.
    const oldPasswordRes = await request(app).post("/api/auth/sign-in/email").send({
      email: changeEmail,
      password: originalPassword,
    });
    expect(oldPasswordRes.status).toBe(401);

    const newPasswordRes = await request(app).post("/api/auth/sign-in/email").send({
      email: changeEmail,
      password: newPassword,
    });
    expect(newPasswordRes.status).toBe(200);
  });
});
