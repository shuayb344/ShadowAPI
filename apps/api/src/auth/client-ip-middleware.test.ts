import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

import {
  createAuthClientIpMiddleware,
  sanitizeVerifiedClientIpHeader,
  type AuthProxyIpRejectedLog,
} from "./client-ip-middleware.js";
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  VERIFIED_CLIENT_IP_HEADER,
  signClientIpRequest,
} from "./client-ip-signature.js";

const SECRET_CURRENT = "production-client-ip-secret-32-bytes!!";
const SECRET_PREVIOUS = "previous-rotated-client-ip-secret-32!!";
const BASE_NOW_MS = 1_700_000_000_000;

interface MockResponseState {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
}

function createMockRequest(options: {
  method?: string;
  originalUrl?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  headersDistinct?: Record<string, string[] | undefined>;
  remoteAddress?: string;
}): Request {
  return {
    method: options.method ?? "POST",
    originalUrl: options.originalUrl ?? "/api/auth/sign-in/email",
    url: options.url ?? "/api/auth/sign-in/email",
    headers: { ...(options.headers ?? {}) },
    ...(options.headersDistinct
      ? { headersDistinct: { ...options.headersDistinct } }
      : {}),
    socket: { remoteAddress: options.remoteAddress ?? "::ffff:127.0.0.1" },
  } as unknown as Request;
}

function createMockResponse(): { res: Response; state: MockResponseState } {
  const state: MockResponseState = {
    statusCode: 200,
    headers: {},
    body: undefined,
  };

  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  } as unknown as Response;

  return { res, state };
}

describe("sanitizeVerifiedClientIpHeader", () => {
  it("strips any client-supplied x-shadowapi-verified-ip header", () => {
    const req = createMockRequest({
      headers: {
        [VERIFIED_CLIENT_IP_HEADER]: "198.51.100.99",
        origin: "https://app.example.com",
      },
    });
    const { res } = createMockResponse();
    const next = vi.fn();

    sanitizeVerifiedClientIpHeader(req, res, next);

    expect(req.headers[VERIFIED_CLIENT_IP_HEADER]).toBeUndefined();
    expect(req.headers.origin).toBe("https://app.example.com");
    expect(next).toHaveBeenCalledTimes(1);
  });
});

describe("createAuthClientIpMiddleware", () => {
  it("rejects invalid configuration eagerly", () => {
    expect(() =>
      createAuthClientIpMiddleware({ requireSignedProxyIp: true }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET/);

    expect(() =>
      createAuthClientIpMiddleware({
        requireSignedProxyIp: true,
        secret: "short",
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_SECRET/);

    expect(() =>
      createAuthClientIpMiddleware({
        requireSignedProxyIp: false,
        previousSecret: SECRET_PREVIOUS,
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET requires/);

    expect(() =>
      createAuthClientIpMiddleware({
        requireSignedProxyIp: true,
        secret: SECRET_CURRENT,
        previousSecret: ` ${SECRET_PREVIOUS}`,
      }),
    ).toThrow(/AUTH_PROXY_CLIENT_IP_PREVIOUS_SECRET/);
  });

  it("verifies valid current-secret signatures, binds originalUrl without query, and sets x-shadowapi-verified-ip", () => {
    const signed = signClientIpRequest({
      ip: "::ffff:203.0.113.42",
      method: "GET",
      pathname: "/api/auth/callback/google",
      secret: SECRET_CURRENT,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signed headers");

    const req = createMockRequest({
      method: "GET",
      originalUrl: "/api/auth/callback/google?code=secret-code&state=123",
      headers: {
        ...signed.headers,
        [VERIFIED_CLIENT_IP_HEADER]: "198.51.100.1",
      },
    });
    const { res, state } = createMockResponse();
    const next = vi.fn();

    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
      now: () => BASE_NOW_MS,
    });
    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(state.statusCode).toBe(200);
    expect(req.headers[VERIFIED_CLIENT_IP_HEADER]).toBe("203.0.113.42");
    expect(req.headers[CLIENT_IP_HEADER]).toBeUndefined();
    expect(req.headers[CLIENT_IP_TIMESTAMP_HEADER]).toBeUndefined();
    expect(req.headers[CLIENT_IP_SIGNATURE_HEADER]).toBeUndefined();
  });

  it("accepts valid previous-secret signatures during secret rotation", () => {
    const signedOld = signClientIpRequest({
      ip: "2001:DB8::1",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_PREVIOUS,
      nowMs: BASE_NOW_MS,
    });
    if (!signedOld.ok) throw new Error("expected signed headers");

    const req = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      headers: { ...signedOld.headers },
    });
    const { res } = createMockResponse();
    const next = vi.fn();

    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
      previousSecret: SECRET_PREVIOUS,
      now: () => BASE_NOW_MS,
    });
    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.headers[VERIFIED_CLIENT_IP_HEADER]).toBe("2001:db8::1");
  });

  it("unwraps one-element headersDistinct arrays and rejects multi-element or comma-joined duplicate headers", () => {
    const signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_CURRENT,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signed headers");

    const logs: AuthProxyIpRejectedLog[] = [];
    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
      now: () => BASE_NOW_MS,
      logWarning: (entry) => logs.push(entry),
      logThrottleWindowMs: 0,
    });

    // 1. One-element headersDistinct array succeeds.
    const singleDistinctReq = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      headers: { ...signed.headers },
      headersDistinct: {
        [CLIENT_IP_HEADER]: [signed.headers[CLIENT_IP_HEADER]],
        [CLIENT_IP_TIMESTAMP_HEADER]: [
          signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        ],
        [CLIENT_IP_SIGNATURE_HEADER]: [
          signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        ],
      },
    });
    const singleRes = createMockResponse();
    const singleNext = vi.fn();
    middleware(singleDistinctReq, singleRes.res, singleNext);
    expect(singleNext).toHaveBeenCalledTimes(1);
    expect(singleDistinctReq.headers[VERIFIED_CLIENT_IP_HEADER]).toBe(
      "203.0.113.42",
    );

    // 2. Multi-element headersDistinct array rejected with 403.
    const multiDistinctReq = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      headers: { ...signed.headers },
      headersDistinct: {
        [CLIENT_IP_HEADER]: [signed.headers[CLIENT_IP_HEADER], "198.51.100.1"],
        [CLIENT_IP_TIMESTAMP_HEADER]: [
          signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        ],
        [CLIENT_IP_SIGNATURE_HEADER]: [
          signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        ],
      },
    });
    const multiRes = createMockResponse();
    const multiNext = vi.fn();
    middleware(multiDistinctReq, multiRes.res, multiNext);
    expect(multiNext).not.toHaveBeenCalled();
    expect(multiRes.state.statusCode).toBe(403);
    expect(multiDistinctReq.headers[VERIFIED_CLIENT_IP_HEADER]).toBeUndefined();
    expect(logs[0]).toEqual({
      event: "auth_proxy_ip_rejected",
      reason: "duplicate-header",
      method: "POST",
      path: "/api/auth/sign-in/email",
    });

    // 3. Comma-joined value inside single-element headersDistinct array rejected with 403.
    const commaDistinctReq = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      headers: {
        ...signed.headers,
        [CLIENT_IP_HEADER]: "203.0.113.42, 198.51.100.1",
      },
      headersDistinct: {
        [CLIENT_IP_HEADER]: ["203.0.113.42, 198.51.100.1"],
        [CLIENT_IP_TIMESTAMP_HEADER]: [
          signed.headers[CLIENT_IP_TIMESTAMP_HEADER],
        ],
        [CLIENT_IP_SIGNATURE_HEADER]: [
          signed.headers[CLIENT_IP_SIGNATURE_HEADER],
        ],
      },
    });
    const commaRes = createMockResponse();
    const commaNext = vi.fn();
    middleware(commaDistinctReq, commaRes.res, commaNext);
    expect(commaNext).not.toHaveBeenCalled();
    expect(commaRes.state.statusCode).toBe(403);
    expect(logs[1]?.reason).toBe("duplicate-header");
  });

  it("rejects missing, invalid, expired, and malformed headers with 403 and emits throttled single-line safe logs", () => {
    const signed = signClientIpRequest({
      ip: "203.0.113.42",
      method: "POST",
      pathname: "/api/auth/sign-in/email",
      secret: SECRET_CURRENT,
      nowMs: BASE_NOW_MS,
    });
    if (!signed.ok) throw new Error("expected signed headers");

    let clockMs = BASE_NOW_MS;
    const logs: AuthProxyIpRejectedLog[] = [];
    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
      now: () => clockMs,
      logWarning: (entry) => logs.push(entry),
      logThrottleWindowMs: 10_000,
    });

    // Missing headers + crafted newline path -> rejected & stripped in log.
    const missingReq = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email\r\nFAKE_LOG_LINE",
      headers: {
        cookie: "session=secret-cookie",
      },
    });
    const missingRes = createMockResponse();
    const next = vi.fn();
    middleware(missingReq, missingRes.res, next);

    expect(next).not.toHaveBeenCalled();
    expect(missingRes.state.statusCode).toBe(403);
    expect(missingRes.state.headers["cache-control"]).toBe("no-store");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toEqual({
      event: "auth_proxy_ip_rejected",
      reason: "missing-headers",
      method: "POST",
      path: "/api/auth/sign-in/emailFAKE_LOG_LINE",
    });

    // Throttled within 10s for same reason.
    clockMs += 5_000;
    middleware(
      createMockRequest({ method: "POST", originalUrl: "/api/auth/sign-in/email" }),
      createMockResponse().res,
      next,
    );
    expect(logs).toHaveLength(1);

    // Logs again after throttle window elapses.
    clockMs += 5_000;
    middleware(
      createMockRequest({ method: "POST", originalUrl: "/api/auth/sign-in/email" }),
      createMockResponse().res,
      next,
    );
    expect(logs).toHaveLength(2);

    // Expired signature (> 30s) -> rejected and zero secret/sig/IP/cookie leaked.
    clockMs = BASE_NOW_MS + 31_000;
    const expiredReq = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      headers: { ...signed.headers, cookie: "session=secret-cookie" },
    });
    const expiredRes = createMockResponse();
    middleware(expiredReq, expiredRes.res, next);
    expect(expiredRes.state.statusCode).toBe(403);
    expect(logs[2]?.reason).toBe("timestamp-out-of-window");

    // Malformed IP / timestamp -> rejected cleanly.
    clockMs = BASE_NOW_MS;
    const malformedRes = createMockResponse();
    middleware(
      createMockRequest({
        method: "POST",
        originalUrl: "/api/auth/sign-in/email",
        headers: {
          ...signed.headers,
          [CLIENT_IP_HEADER]: "01.2.3.4",
        },
      }),
      malformedRes.res,
      next,
    );
    expect(malformedRes.state.statusCode).toBe(403);

    const malformedTsRes = createMockResponse();
    middleware(
      createMockRequest({
        method: "POST",
        originalUrl: "/api/auth/sign-in/email",
        headers: {
          ...signed.headers,
          [CLIENT_IP_TIMESTAMP_HEADER]: "01700000000",
        },
      }),
      malformedTsRes.res,
      next,
    );
    expect(malformedTsRes.state.statusCode).toBe(403);

    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(SECRET_CURRENT);
    expect(serializedLogs).not.toContain(
      signed.headers[CLIENT_IP_SIGNATURE_HEADER],
    );
    expect(serializedLogs).not.toContain("203.0.113.42");
    expect(serializedLogs).not.toContain("1700000000");
    expect(serializedLogs).not.toContain("secret-cookie");
  });

  it("uses sanitized socket IP in non-production and ignores X-Forwarded-For, X-Real-IP, and verified-IP headers", () => {
    const req = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
      remoteAddress: "::ffff:127.0.0.1",
      headers: {
        "x-forwarded-for": "198.51.100.10",
        "x-real-ip": "198.51.100.20",
        [VERIFIED_CLIENT_IP_HEADER]: "198.51.100.30",
        [CLIENT_IP_HEADER]: "198.51.100.40",
      },
    });
    const { res } = createMockResponse();
    const next = vi.fn();

    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: false,
    });
    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.headers[VERIFIED_CLIENT_IP_HEADER]).toBe("127.0.0.1");
    expect(req.headers[CLIENT_IP_HEADER]).toBeUndefined();
  });

  it("adds the request ID and a suppressed count without changing throttling", () => {
    let clockMs = BASE_NOW_MS;
    const logs: AuthProxyIpRejectedLog[] = [];
    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
      now: () => clockMs,
      logWarning: (entry) => logs.push(entry),
      logThrottleWindowMs: 10_000,
    });

    const identifiedRequest = createMockRequest({
      method: "POST",
      originalUrl: "/api/auth/sign-in/email",
    });
    identifiedRequest.id = "req-abc";
    middleware(identifiedRequest, createMockResponse().res, vi.fn());

    // Two rejections inside the throttle window are counted, not logged.
    for (const offset of [1_000, 2_000]) {
      clockMs = BASE_NOW_MS + offset;
      middleware(
        createMockRequest({ method: "POST", originalUrl: "/api/auth/sign-in/email" }),
        createMockResponse().res,
        vi.fn(),
      );
    }

    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      event: "auth_proxy_ip_rejected",
      reason: "missing-headers",
      method: "POST",
      path: "/api/auth/sign-in/email",
      requestId: "req-abc",
    });
    expect(logs[0]).not.toHaveProperty("suppressedCount");

    // The next rejection after the window reports the two suppressed ones.
    clockMs = BASE_NOW_MS + 12_000;
    middleware(
      createMockRequest({ method: "POST", originalUrl: "/api/auth/sign-in/email" }),
      createMockResponse().res,
      vi.fn(),
    );

    expect(logs).toHaveLength(2);
    expect(logs[1]).toMatchObject({
      event: "auth_proxy_ip_rejected",
      reason: "missing-headers",
      suppressedCount: 2,
    });
    expect(logs[1]).not.toHaveProperty("requestId");
  });

  it("exempts narrow public OAuth/JWKS/discovery routes in production while keeping consent and sign-in HMAC-protected", () => {
    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
    });

    for (const publicPath of [
      "/api/auth/oauth2/authorize",
      "/api/auth/oauth2/token",
      "/api/auth/oauth2/revoke",
      "/api/auth/oauth2/introspect",
      "/api/auth/jwks",
      "/api/auth/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server",
    ]) {
      const req = createMockRequest({
        method: "GET",
        originalUrl: publicPath,
        remoteAddress: "198.51.100.20",
      });
      const { res, state } = createMockResponse();
      const next = vi.fn();

      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(state.statusCode).toBe(200);
      expect(req.headers[VERIFIED_CLIENT_IP_HEADER]).toBe("198.51.100.20");
    }

    for (const protectedPath of [
      "/api/auth/oauth2/consent",
      "/api/auth/oauth2/continue",
      "/api/auth/sign-in/email",
      "/api/auth/get-session",
    ]) {
      const req = createMockRequest({
        method: "POST",
        originalUrl: protectedPath,
      });
      const { res, state } = createMockResponse();
      const next = vi.fn();

      middleware(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(state.statusCode).toBe(403);
    }
  });

  it("fails closed through HMAC verification on path-traversal, percent-encoded, and extra-segment variations", () => {
    const middleware = createAuthClientIpMiddleware({
      requireSignedProxyIp: true,
      secret: SECRET_CURRENT,
    });

    for (const trickyPath of [
      "/api/auth/oauth2/../sign-in/email",
      "/api/auth/oauth2/%74oken",
      "/api/auth/oauth2/token/extra",
    ]) {
      const req = createMockRequest({
        method: "POST",
        originalUrl: trickyPath,
        url: trickyPath,
      });
      const { res, state } = createMockResponse();
      const next = vi.fn();

      middleware(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(state.statusCode).toBe(403);
      expect(state.body).toEqual({
        error: "Forbidden",
        message: "Client IP verification failed",
      });
    }
  });
});
