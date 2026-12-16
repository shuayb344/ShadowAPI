import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "../db/client.js";
import type { Auth } from "./auth.js";
import {
  DelegatedAuthError,
  type AuthenticatedUser,
  type DelegatedOAuthAuthContext,
} from "./delegated-jwt.js";
import {
  requireAuth,
  requireScope,
  requireSessionOnly,
  type ShadowApiOAuthScope,
} from "./middleware.js";

interface MockContext {
  req: Request;
  res: Response;
  next: ReturnType<typeof vi.fn> & NextFunction;
  headersSent: Record<string, string>;
}

function createMockContext(
  headers: Record<string, string | string[] | undefined> = {},
): MockContext {
  const headersSent: Record<string, string> = {};
  const req = {
    headers,
  } as unknown as Request;

  const res = {
    setHeader: vi.fn((name: string, value: string) => {
      headersSent[name.toLowerCase()] = value;
    }),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;

  const next = vi.fn() as unknown as ReturnType<typeof vi.fn> & NextFunction;

  return { req, res, next, headersSent };
}

function createMockUser(): AuthenticatedUser {
  return {
    id: "7537b0d0-e4a1-4322-8356-9a2dae11a3b1",
    email: "developer@example.com",
    emailVerified: true,
    name: "Test Developer",
    image: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function createMockAuth(getSessionMock = vi.fn()) {
  return {
    auth: {
      api: {
        getSession: getSessionMock,
      },
    } as unknown as Auth,
    getSessionMock,
  };
}

function createOAuthContext(
  scopes: string[],
  user = createMockUser(),
): DelegatedOAuthAuthContext {
  return {
    kind: "oauth",
    user,
    clientId: "shadowapi-mcp-client",
    scopes: new Set(scopes),
    token: {
      jti: "jti-123",
      iat: 1_700_000_000,
      exp: 1_700_000_060,
      iss: "https://api.shadowapi.com",
      aud: "https://api.shadowapi.com",
    },
  };
}

describe("requireAuth middleware", () => {
  it("returns HTTP 401 and does not call next() when session is missing", async () => {
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue(null),
    );
    const { req, res, next } = createMockContext({});

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "Unauthorized",
      message: "Authentication required",
    });
    expect(next).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
    expect(req.session).toBeUndefined();
    expect(req.authContext).toBeUndefined();
  });

  it("returns HTTP 401 and does not call next() when session is invalid or expired", async () => {
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue(null),
    );
    const { req, res, next } = createMockContext({
      cookie: "better-auth.session_token=expired-or-invalid-token",
    });

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({
      error: "Unauthorized",
      message: "Authentication required",
    });
    expect(next).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
    expect(req.session).toBeUndefined();
    expect(req.authContext).toBeUndefined();
  });

  it("attaches user, session, and session authContext on valid browser session", async () => {
    const mockUser = createMockUser();
    const mockSession = {
      id: "3c7b2a65-f938-4e89-a292-bd741126131c",
      userId: mockUser.id,
      token: "valid-session-token",
      expiresAt: new Date(Date.now() + 3600_000),
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue({ user: mockUser, session: mockSession }),
    );
    const { req, res, next } = createMockContext({
      cookie: `better-auth.session_token=${mockSession.token}`,
    });

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(req.user).toBe(mockUser);
    expect(req.session).toBe(mockSession);
    expect(req.authContext).toEqual({
      kind: "session",
      user: mockUser,
    });
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  it("forwards unexpected errors to next(error) without returning HTTP 401", async () => {
    const databaseError = new Error("PostgreSQL connection timeout");
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockRejectedValue(databaseError),
    );
    const { req, res, next } = createMockContext({
      cookie: "better-auth.session_token=some-token",
    });

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(databaseError);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
    expect(req.user).toBeUndefined();
    expect(req.session).toBeUndefined();
  });

  it("converts incoming headers to a Web Headers instance for session lookup", async () => {
    let capturedHeaders: Headers | undefined;
    const getSessionMock = vi
      .fn()
      .mockImplementation(async ({ headers }: { headers: Headers }) => {
        capturedHeaders = headers;
        return null;
      });
    const { auth } = createMockAuth(getSessionMock);
    const { req, res, next } = createMockContext({
      cookie: "better-auth.session_token=sample-session-token; theme=dark",
      "x-custom-header": "custom-value",
    });

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(capturedHeaders).toBeInstanceOf(Headers);
    expect(capturedHeaders?.get("cookie")).toBe(
      "better-auth.session_token=sample-session-token; theme=dark",
    );
    expect(capturedHeaders?.get("x-custom-header")).toBe("custom-value");
  });

  it("authenticates a valid delegated Bearer token without creating a fake session", async () => {
    const oauthContext = createOAuthContext(["projects:read"]);
    const verifyDelegatedToken = vi.fn().mockResolvedValue(oauthContext);
    const { auth, getSessionMock } = createMockAuth();
    const { req, res, next } = createMockContext({
      authorization: "Bearer valid.jwt.token",
    });

    const middleware = requireAuth(auth, {
      db: {} as Database,
      issuer: "https://api.shadowapi.com",
      audience: "https://api.shadowapi.com",
      verifyDelegatedToken,
    });
    await middleware(req, res, next);

    expect(verifyDelegatedToken).toHaveBeenCalledWith("valid.jwt.token", {
      auth,
      db: expect.anything(),
      issuer: "https://api.shadowapi.com",
      audience: "https://api.shadowapi.com",
    });
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(req.user).toBe(oauthContext.user);
    expect(req.session).toBeUndefined();
    expect(req.authContext).toBe(oauthContext);
    expect(next).toHaveBeenCalledWith();
  });

  it("gives valid Bearer token precedence over browser session cookies", async () => {
    const oauthContext = createOAuthContext(["endpoints:read"]);
    const verifyDelegatedToken = vi.fn().mockResolvedValue(oauthContext);
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue({
        user: createMockUser(),
        session: { id: "sess-1" },
      }),
    );
    const { req, res, next } = createMockContext({
      authorization: "Bearer valid.jwt.token",
      cookie: "better-auth.session_token=valid-cookie",
    });

    const middleware = requireAuth(auth, { verifyDelegatedToken });
    await middleware(req, res, next);

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(req.authContext?.kind).toBe("oauth");
    expect(req.session).toBeUndefined();
    expect(next).toHaveBeenCalledWith();
  });

  it("never falls back to browser cookies when an explicit Bearer token is invalid or expired", async () => {
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue({
        user: createMockUser(),
        session: { id: "sess-1" },
      }),
    );

    const invalidCtx = createMockContext({
      authorization: "Bearer invalid.jwt.token",
      cookie: "better-auth.session_token=valid-cookie",
    });
    const invalidMiddleware = requireAuth(auth, {
      verifyDelegatedToken: vi
        .fn()
        .mockRejectedValue(
          new DelegatedAuthError("invalid_token", 401, "Invalid access token"),
        ),
    });
    await invalidMiddleware(invalidCtx.req, invalidCtx.res, invalidCtx.next);

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(invalidCtx.res.status).toHaveBeenCalledWith(401);
    expect(invalidCtx.headersSent["www-authenticate"]).toBe(
      'Bearer error="invalid_token"',
    );
    expect(invalidCtx.req.user).toBeUndefined();
    expect(invalidCtx.req.authContext).toBeUndefined();
    expect(invalidCtx.next).not.toHaveBeenCalled();

    const expiredCtx = createMockContext({
      authorization: "Bearer expired.jwt.token",
      cookie: "better-auth.session_token=valid-cookie",
    });
    const expiredMiddleware = requireAuth(auth, {
      verifyDelegatedToken: vi
        .fn()
        .mockRejectedValue(
          new DelegatedAuthError(
            "expired_token",
            401,
            "Access token has expired",
          ),
        ),
    });
    await expiredMiddleware(expiredCtx.req, expiredCtx.res, expiredCtx.next);

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(expiredCtx.res.status).toHaveBeenCalledWith(401);
    expect(expiredCtx.headersSent["www-authenticate"]).toBe(
      'Bearer error="expired_token"',
    );
    expect(expiredCtx.next).not.toHaveBeenCalled();
  });

  it("returns 503 when JWKS infrastructure is unavailable", async () => {
    const { auth, getSessionMock } = createMockAuth();
    const { req, res, next } = createMockContext({
      authorization: "Bearer some.jwt.token",
    });

    const middleware = requireAuth(auth, {
      verifyDelegatedToken: vi
        .fn()
        .mockRejectedValue(
          new DelegatedAuthError(
            "jwks_unavailable",
            503,
            "Authentication service temporarily unavailable",
          ),
        ),
    });
    await middleware(req, res, next);

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      error: "Service Unavailable",
      message: "Authentication service temporarily unavailable",
    });
    expect(next).not.toHaveBeenCalled();
  });

  it("rejects malformed Authorization headers and unsupported schemes without falling back to cookies", async () => {
    const { auth, getSessionMock } = createMockAuth(
      vi.fn().mockResolvedValue({
        user: createMockUser(),
        session: { id: "sess-1" },
      }),
    );
    const verifyDelegatedToken = vi.fn();
    const middleware = requireAuth(auth, { verifyDelegatedToken });

    const invalidHeaders: Array<string | string[]> = [
      "",
      "   ",
      "Bearer",
      "Bearer   ",
      "Bearer token-part-1 token-part-2",
      "Basic dXNlcjpwYXNz",
      "DPoP some-token",
      "Bearer token-1, Bearer token-2",
      ["Bearer token-1", "Bearer token-2"],
    ];

    for (const authorization of invalidHeaders) {
      const { req, res, next } = createMockContext({
        authorization,
        cookie: "better-auth.session_token=valid-cookie",
      });
      await middleware(req, res, next);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(next).not.toHaveBeenCalled();
      expect(req.user).toBeUndefined();
      expect(req.authContext).toBeUndefined();
    }

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(verifyDelegatedToken).not.toHaveBeenCalled();
  });

  it("forwards unexpected DB infrastructure errors during Bearer verification to next(error)", async () => {
    const dbError = new Error("Database connection lost");
    const { auth } = createMockAuth();
    const { req, res, next } = createMockContext({
      authorization: "Bearer valid.jwt.token",
    });

    const middleware = requireAuth(auth, {
      verifyDelegatedToken: vi.fn().mockRejectedValue(dbError),
    });
    await middleware(req, res, next);

    expect(next).toHaveBeenCalledWith(dbError);
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe("requireScope middleware", () => {
  it("rejects empty or unapproved scope configuration at construction time", () => {
    expect(() => requireScope()).toThrow(
      "requireScope requires at least one scope",
    );
    expect(() =>
      requireScope("admin:all" as unknown as ShadowApiOAuthScope),
    ).toThrow("Invalid OAuth scope");
  });

  it("returns 401 when request is unauthenticated", () => {
    const middleware = requireScope("projects:read");
    const { req, res, next } = createMockContext();

    middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows authenticated browser sessions without checking OAuth scopes", () => {
    const middleware = requireScope("projects:read", "projects:write");
    const { req, res, next } = createMockContext();
    const user = createMockUser();
    req.user = user;
    req.authContext = { kind: "session", user };

    middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("allows OAuth identity holding all required scopes", () => {
    const middleware = requireScope("projects:read", "endpoints:read");
    const { req, res, next } = createMockContext();
    const oauthContext = createOAuthContext([
      "projects:read",
      "endpoints:read",
      "routes:read",
    ]);
    req.user = oauthContext.user;
    req.authContext = oauthContext;

    middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("rejects OAuth identity missing a required scope with 403 and WWW-Authenticate challenge", () => {
    const middleware = requireScope("projects:read", "endpoints:write");
    const { req, res, next, headersSent } = createMockContext();
    const oauthContext = createOAuthContext(["projects:read"]);
    req.user = oauthContext.user;
    req.authContext = oauthContext;

    middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(headersSent["www-authenticate"]).toBe(
      'Bearer error="insufficient_scope", scope="endpoints:write"',
    );
    expect(res.json).toHaveBeenCalledWith({
      error: "insufficient_scope",
      message: "Insufficient scope",
    });
  });

  it("does not treat write scopes as implicitly granting read scopes", () => {
    const middleware = requireScope("projects:read");
    const { req, res, next, headersSent } = createMockContext();
    const oauthContext = createOAuthContext(["projects:write"]);
    req.user = oauthContext.user;
    req.authContext = oauthContext;

    middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(headersSent["www-authenticate"]).toBe(
      'Bearer error="insufficient_scope", scope="projects:read"',
    );
  });

  it("includes all missing scopes in WWW-Authenticate when multiple scopes are absent", () => {
    const middleware = requireScope("projects:read", "endpoints:write");
    const { req, res, next, headersSent } = createMockContext();
    const oauthContext = createOAuthContext(["history:read"]);
    req.user = oauthContext.user;
    req.authContext = oauthContext;

    middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(headersSent["www-authenticate"]).toBe(
      'Bearer error="insufficient_scope", scope="projects:read endpoints:write"',
    );
  });

  it("returns 401 when req.user is present without req.authContext or with unexpected runtime kind", () => {
    const middleware = requireScope("projects:read");

    const missingCtx = createMockContext();
    missingCtx.req.user = createMockUser();
    middleware(missingCtx.req, missingCtx.res, missingCtx.next);
    expect(missingCtx.res.status).toHaveBeenCalledWith(401);
    expect(missingCtx.next).not.toHaveBeenCalled();

    const unknownKindCtx = createMockContext();
    const user = createMockUser();
    unknownKindCtx.req.user = user;
    unknownKindCtx.req.authContext = {
      kind: "unexpected",
      user,
    } as unknown as DelegatedOAuthAuthContext;
    middleware(unknownKindCtx.req, unknownKindCtx.res, unknownKindCtx.next);
    expect(unknownKindCtx.res.status).toHaveBeenCalledWith(401);
    expect(unknownKindCtx.next).not.toHaveBeenCalled();
  });
});

describe("requireSessionOnly middleware", () => {
  it("returns 401 for unauthenticated requests", () => {
    const middleware = requireSessionOnly();
    const { req, res, next } = createMockContext();

    middleware(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it("allows authenticated browser sessions", () => {
    const middleware = requireSessionOnly();
    const { req, res, next } = createMockContext();
    const user = createMockUser();
    req.user = user;
    req.authContext = { kind: "session", user };

    middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("rejects delegated OAuth identities with 403", () => {
    const middleware = requireSessionOnly();
    const { req, res, next } = createMockContext();
    const oauthContext = createOAuthContext(["projects:read"]);
    req.user = oauthContext.user;
    req.authContext = oauthContext;

    middleware(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: "Forbidden",
      message: "This operation requires a browser session",
    });
  });

  it("returns 401 when req.user is present without req.authContext or with unexpected runtime kind", () => {
    const middleware = requireSessionOnly();

    const missingCtx = createMockContext();
    missingCtx.req.user = createMockUser();
    middleware(missingCtx.req, missingCtx.res, missingCtx.next);
    expect(missingCtx.res.status).toHaveBeenCalledWith(401);
    expect(missingCtx.next).not.toHaveBeenCalled();

    const unknownKindCtx = createMockContext();
    const user = createMockUser();
    unknownKindCtx.req.user = user;
    unknownKindCtx.req.authContext = {
      kind: "unexpected",
      user,
    } as unknown as DelegatedOAuthAuthContext;
    middleware(unknownKindCtx.req, unknownKindCtx.res, unknownKindCtx.next);
    expect(unknownKindCtx.res.status).toHaveBeenCalledWith(401);
    expect(unknownKindCtx.next).not.toHaveBeenCalled();
  });
});
