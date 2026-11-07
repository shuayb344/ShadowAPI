import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import type { Auth } from "./auth.js";
import { requireAuth } from "./middleware.js";

interface MockContext {
  req: Request;
  res: Response;
  next: ReturnType<typeof vi.fn> & NextFunction;
}

function createMockContext(
  headers: Record<string, string | string[] | undefined> = {},
): MockContext {
  const req = {
    headers,
  } as unknown as Request;

  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;

  const next = vi.fn() as unknown as ReturnType<typeof vi.fn> & NextFunction;

  return { req, res, next };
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

describe("requireAuth middleware", () => {
  it("returns HTTP 401 and does not call next() when session is missing", async () => {
    const { auth, getSessionMock } = createMockAuth(vi.fn().mockResolvedValue(null));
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
  });

  it("returns HTTP 401 and does not call next() when session is invalid or expired", async () => {
    const { auth, getSessionMock } = createMockAuth(vi.fn().mockResolvedValue(null));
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
  });

  it("attaches user and session to request and calls next() on valid session", async () => {
    const mockUser = {
      id: "7537b0d0-e4a1-4322-8356-9a2dae11a3b1",
      email: "developer@example.com",
      emailVerified: true,
      name: "Test Developer",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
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
    expect(req.user).toEqual(mockUser);
    expect(req.session).toEqual(mockSession);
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

  it("converts incoming headers to a Web Headers instance preserving cookie and authorization", async () => {
    let capturedHeaders: Headers | undefined;
    const getSessionMock = vi.fn().mockImplementation(async ({ headers }: { headers: Headers }) => {
      capturedHeaders = headers;
      return null;
    });
    const { auth } = createMockAuth(getSessionMock);
    const { req, res, next } = createMockContext({
      cookie: "better-auth.session_token=sample-session-token; theme=dark",
      authorization: "Bearer bearer-sample-token",
      "x-custom-header": "custom-value",
    });

    const middleware = requireAuth(auth);
    await middleware(req, res, next);

    expect(getSessionMock).toHaveBeenCalledTimes(1);
    expect(capturedHeaders).toBeInstanceOf(Headers);
    expect(capturedHeaders?.get("cookie")).toBe(
      "better-auth.session_token=sample-session-token; theme=dark",
    );
    expect(capturedHeaders?.get("authorization")).toBe("Bearer bearer-sample-token");
    expect(capturedHeaders?.get("x-custom-header")).toBe("custom-value");
  });
});
