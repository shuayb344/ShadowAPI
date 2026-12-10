import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import {
  CLIENT_IP_HEADER,
  CLIENT_IP_SIGNATURE_HEADER,
  CLIENT_IP_TIMESTAMP_HEADER,
  VERIFIED_CLIENT_IP_HEADER,
  signClientIpRequest,
} from "./auth/client-ip-signature.js";
import { requireAuth } from "./auth/middleware.js";
import { getAuthConfig } from "./auth/config.js";
import type { Database } from "./db/client.js";
import * as schema from "./db/schema.js";

function fakeEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "development",
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "0123456789abcdef0123456789abcdef",
    ...overrides,
  };
}

function makeDrizzleDatabase(): Database {
  return drizzle.mock({ schema }) as unknown as Database;
}

/**
 * Lightweight mock DB returning empty result sets for `/mock` endpoint resolution
 * so HTTP middleware tests can exercise Express routing, `trust proxy`, and
 * `/mock` rate limiting without a live PostgreSQL instance.
 */
function makeEmptyMockLookupDatabase(): Database {
  const emptyPromise = Promise.resolve([]);
  const queryBuilder = {
    from: () => ({
      where: () => emptyPromise,
    }),
  };

  return {
    select: () => queryBuilder,
  } as unknown as Database;
}

function createTestApp(overrides: Partial<Parameters<typeof createApp>[0]> = {}) {
  const config = getAuthConfig(fakeEnv());
  const db = makeDrizzleDatabase();
  const auth = createAuth(db, config);
  return createApp({ auth, ...overrides });
}

describe("GET /health", () => {
  it("responds with HTTP 200 and a healthy JSON body when auth is configured", async () => {
    const app = createTestApp();
    const response = await request(app).get("/health");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "ok", service: "shadowapi-api" });
  });
});

describe("GET /ready", () => {
  it("returns 200 with a ready body when the database probe succeeds", async () => {
    const probe = vi.fn(async () => {});
    const app = createTestApp({ readinessProbe: probe });
    const response = await request(app).get("/ready");

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "ready" });
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("returns 503 with a generic body when the probe fails", async () => {
    const error = Object.assign(
      new Error("connect ECONNREFUSED 10.1.2.3:5432 password=secret"),
      {
        code: "ECONNREFUSED",
        errno: -111,
        syscall: "connect",
        address: "10.1.2.3",
        port: 5432,
      },
    );
    const app = createTestApp({
      readinessProbe: async () => {
        throw error;
      },
    });
    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "not_ready" });

    const body = JSON.stringify(response.body);
    for (const fragment of [
      "ECONNREFUSED",
      "10.1.2.3",
      "5432",
      "postgresql://",
      "password",
      "secret",
    ]) {
      expect(body).not.toContain(fragment);
    }
  });

  it("returns 503 when no readiness probe is configured", async () => {
    const app = createTestApp();
    const response = await request(app).get("/ready");

    expect(response.status).toBe(503);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({ status: "not_ready" });
  });

  it("keeps /health successful during a database failure and never runs the probe", async () => {
    const probe = vi.fn(async () => {
      throw new Error("database down");
    });
    const failingDb = {
      select: () => ({
        from: () => ({
          where: () => Promise.reject(new Error("database down")),
        }),
      }),
    } as unknown as Database;
    const app = createTestApp({ db: failingDb, readinessProbe: probe });

    const health = await request(app).get("/health");

    expect(health.status).toBe(200);
    expect(health.headers["cache-control"]).toBe("no-store");
    expect(health.body).toEqual({ status: "ok", service: "shadowapi-api" });
    expect(probe).not.toHaveBeenCalled();
  });

  it("needs no authentication and does not share the /mock rate limit", async () => {
    const app = createTestApp({
      db: makeEmptyMockLookupDatabase(),
      readinessProbe: async () => {},
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    await request(app).get("/mock/ep_unknown");
    const blockedMock = await request(app).get("/mock/ep_unknown");
    expect(blockedMock.status).toBe(429);

    const ready = await request(app).get("/ready");

    expect(ready.status).toBe(200);
    expect(ready.body).toEqual({ status: "ready" });
    expect(ready.headers["ratelimit-limit"]).toBeUndefined();
    expect(ready.headers["set-cookie"]).toBeUndefined();
  });
});

describe("Better Auth endpoints (/api/auth/*)", () => {
  it("reaches Better Auth and returns 200 for the ok health probe", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/auth/ok");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it("returns HTTP 404 for an unknown Better Auth endpoint", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/auth/unknown-endpoint");

    expect(response.status).toBe(404);
  });
});

describe("JSON 404 fallback", () => {
  it("returns HTTP 404 JSON for unknown /api/* routes", async () => {
    const app = createTestApp();
    const response = await request(app).get("/api/nonexistent-route");

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({
      error: "Not Found",
      message: "Route not found",
    });
  });

  it("returns HTTP 404 JSON for unknown non-GET /api/* requests", async () => {
    const app = createTestApp();
    const response = await request(app).post("/api/unknown/resource").send({ test: true });

    expect(response.status).toBe(404);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({
      error: "Not Found",
      message: "Route not found",
    });
  });
});

describe("Trusted proxy configuration & /mock rate limiting", () => {
  it("defaults Express trust proxy setting to false", () => {
    const app = createTestApp();
    expect(app.get("trust proxy")).toBe(false);
  });

  it("maps injected trustProxy: 0 cleanly to Express false", () => {
    const zeroHopApp = createTestApp({ trustProxy: 0 });
    expect(zeroHopApp.get("trust proxy")).toBe(false);
  });

  it("applies validated numeric hop counts to Express trust proxy and rejects invalid hop counts", () => {
    const oneHopApp = createTestApp({ trustProxy: 1 });
    expect(oneHopApp.get("trust proxy")).toBe(1);

    const twoHopApp = createTestApp({ trustProxy: 2 });
    expect(twoHopApp.get("trust proxy")).toBe(2);

    expect(() => createTestApp({ trustProxy: -1 })).toThrow(
      "TRUST_PROXY_HOPS must be an integer between 0 and 10",
    );
    expect(() => createTestApp({ trustProxy: 11 })).toThrow(
      "TRUST_PROXY_HOPS must be an integer between 0 and 10",
    );
  });

  it("ignores simulated X-Forwarded-For headers when trust proxy is disabled (false)", async () => {
    const mockDb = makeEmptyMockLookupDatabase();
    const app = createTestApp({
      db: mockDb,
      trustProxy: false,
      mockRateLimit: { windowMs: 60_000, maxRequests: 2 },
    });

    // Different X-Forwarded-For headers from the same loopback test socket must share one bucket
    const r1 = await request(app)
      .get("/mock/ep_unknown_1")
      .set("X-Forwarded-For", "203.0.113.10");
    expect(r1.status).toBe(404);
    expect(r1.headers["ratelimit-remaining"]).toBe("1");

    const r2 = await request(app)
      .get("/mock/ep_unknown_2")
      .set("X-Forwarded-For", "203.0.113.20");
    expect(r2.status).toBe(404);
    expect(r2.headers["ratelimit-remaining"]).toBe("0");

    const r3 = await request(app)
      .get("/mock/ep_unknown_3")
      .set("X-Forwarded-For", "203.0.113.30");
    expect(r3.status).toBe(429);
    expect(r3.headers["retry-after"]).toBeDefined();
  });

  // Note: Supertest X-Forwarded-For headers simulate forwarded headers in Express only;
  // they do not verify network-edge proxy stripping or real reverse-proxy security.
  it("resolves rightmost proxy hop for simulated X-Forwarded-For when trustProxy is 1 and ignores spoofed leftmost entries", async () => {
    const mockDb = makeEmptyMockLookupDatabase();
    const app = createTestApp({
      db: mockDb,
      trustProxy: 1,
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    // Client 203.0.113.10 consumes its 1-request allowance
    const clientARes1 = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "1.1.1.1, 203.0.113.10");
    expect(clientARes1.status).toBe(404);
    expect(clientARes1.headers["ratelimit-remaining"]).toBe("0");

    // Changing only the spoofed leftmost entry while preserving proxy-appended 203.0.113.10 still hits 429
    const clientASpoofAttempt = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "8.8.8.8, 203.0.113.10");
    expect(clientASpoofAttempt.status).toBe(429);

    // A different proxy-appended client IP gets an independent bucket
    const clientBRes = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "1.1.1.1, 203.0.113.20");
    expect(clientBRes.status).toBe(404);
    expect(clientBRes.headers["ratelimit-remaining"]).toBe("0");
  });

  // Note: Simulates a 2-hop proxy chain header in Supertest; real proxy chain integrity must be validated in deployment.
  it("resolves the 2nd rightmost IP for simulated X-Forwarded-For when trustProxy is 2", async () => {
    const mockDb = makeEmptyMockLookupDatabase();
    const app = createTestApp({
      db: mockDb,
      trustProxy: 2,
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    // 2 hops from right: [client=198.51.100.7, cdn=10.0.0.1]
    const first = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "9.9.9.9, 198.51.100.7, 10.0.0.1");
    expect(first.status).toBe(404);

    // Varying leftmost spoofed entry or downstream proxy edge IP keeps 198.51.100.7 rate-limited
    const second = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "4.4.4.4, 198.51.100.7, 10.0.0.2");
    expect(second.status).toBe(429);

    // Distinct 2nd-rightmost client IP passes
    const otherClient = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "9.9.9.9, 198.51.100.8, 10.0.0.1");
    expect(otherClient.status).toBe(404);
  });

  it("exempts /health and management routes (/api/*) even when /mock is rate-limited", async () => {
    const mockDb = makeEmptyMockLookupDatabase();
    const app = createTestApp({
      db: mockDb,
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    await request(app).get("/mock/ep_unknown");
    const blockedMock = await request(app).get("/mock/ep_unknown");
    expect(blockedMock.status).toBe(429);

    const healthRes = await request(app).get("/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers["ratelimit-limit"]).toBeUndefined();

    const authOkRes = await request(app).get("/api/auth/ok");
    expect(authOkRes.status).toBe(200);
    // Uses its own general auth limiter rather than sharing the exhausted /mock bucket.
    expect(authOkRes.headers["ratelimit-limit"]).toBe("120");
    expect(authOkRes.headers["ratelimit-remaining"]).toBe("119");

    // Management route runs requireAuth before DB -> returns 401 cleanly without being blocked by /mock limiter
    const mgmtRes = await request(app).get("/api/projects");
    expect(mgmtRes.status).toBe(401);
    expect(mgmtRes.headers["ratelimit-limit"]).toBeUndefined();

    // Unknown /api route still returns JSON 404 cleanly
    const unknownApiRes = await request(app).get("/api/nonexistent");
    expect(unknownApiRes.status).toBe(404);
    expect(unknownApiRes.headers["ratelimit-limit"]).toBeUndefined();
  });

  it("does not invoke /mock DB queries when rate-limited and keeps strict:false JSON body parsing on /mock", async () => {
    const selectSpy = vi.fn(() => ({
      from: () => ({
        where: () => Promise.resolve([]),
      }),
    }));
    const spyDb = { select: selectSpy } as unknown as Database;
    const app = createTestApp({
      db: spyDb,
      mockRateLimit: { windowMs: 60_000, maxRequests: 1 },
    });

    const first = await request(app)
      .post("/mock/ep_unknown/data")
      .set("Content-Type", "application/json")
      .send('"primitive-string"');
    expect(first.status).toBe(404);
    expect(selectSpy).toHaveBeenCalledTimes(1);

    const second = await request(app)
      .post("/mock/ep_unknown/data")
      .set("Content-Type", "application/json")
      .send('"primitive-string"');
    expect(second.status).toBe(429);
    // Rejected at middleware before DB lookup or body parsing
    expect(selectSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Auth proxy signed client-IP verification in Express", () => {
  const SECRET_CURRENT = "production-client-ip-secret-32-bytes!!";
  const SECRET_PREVIOUS = "previous-rotated-client-ip-secret-32!!";
  const FIXED_NOW_MS = 1_700_000_000_000;

  it("rejects unsigned production /api/auth/* requests with 403 before Better Auth, even with trustProxy >= 1", async () => {
    const selectSpy = vi.fn();
    const spyDb = { select: selectSpy } as unknown as Database;
    const auth = createAuth(spyDb, getAuthConfig(fakeEnv()));
    const app = createApp({
      auth,
      trustProxy: 1,
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: SECRET_CURRENT,
        now: () => FIXED_NOW_MS,
        logWarning: vi.fn(),
      },
    });

    const response = await request(app)
      .post("/api/auth/sign-in/email")
      .set("X-Forwarded-For", "203.0.113.10")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10")
      .send({ email: "user@example.com", password: "password123" });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      error: "Forbidden",
      message: "Client IP verification failed",
    });
    // Rejected before Better Auth invokes database queries.
    expect(selectSpy).not.toHaveBeenCalled();

    // /health remains unaffected.
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
  });

  it("accepts valid current and previous secret signatures in production and exposes sanitized verified IP", async () => {
    const config = getAuthConfig(fakeEnv());
    const auth = createAuth(makeDrizzleDatabase(), config);
    const app = createApp({
      auth,
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: SECRET_CURRENT,
        previousSecret: SECRET_PREVIOUS,
        now: () => FIXED_NOW_MS,
        logWarning: vi.fn(),
      },
    });

    const currentSigned = signClientIpRequest({
      ip: "203.0.113.42",
      method: "GET",
      pathname: "/api/auth/ok",
      secret: SECRET_CURRENT,
      nowMs: FIXED_NOW_MS,
    });
    if (!currentSigned.ok) throw new Error("expected signed headers");

    const okCurrent = await request(app)
      .get("/api/auth/ok")
      .set({ ...currentSigned.headers })
      .set(VERIFIED_CLIENT_IP_HEADER, "198.51.100.99");
    expect(okCurrent.status).toBe(200);
    expect(okCurrent.body).toEqual({ ok: true });

    const previousSigned = signClientIpRequest({
      ip: "198.51.100.50",
      method: "GET",
      pathname: "/api/auth/ok",
      secret: SECRET_PREVIOUS,
      nowMs: FIXED_NOW_MS,
    });
    if (!previousSigned.ok) throw new Error("expected signed headers");

    const okPrevious = await request(app)
      .get("/api/auth/ok")
      .set({ ...previousSigned.headers });
    expect(okPrevious.status).toBe(200);
  });

  it("strips spoofed x-shadowapi-verified-ip globally ahead of non-auth routes and ignores X-Forwarded-For locally", async () => {
    const auth = createAuth(makeDrizzleDatabase(), getAuthConfig(fakeEnv()));
    let observedNonAuthHeader: string | string[] | undefined = "not-checked";
    let observedAuthHeader: string | string[] | undefined = "not-checked";

    const spyAuth = {
      handler: auth.handler,
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          observedNonAuthHeader = headers.get(VERIFIED_CLIENT_IP_HEADER) ?? undefined;
          return null;
        },
      },
    } as unknown as ReturnType<typeof createAuth>;

    const app = createApp({
      auth: spyAuth,
      trustProxy: 1,
      authProxyClientIp: { requireSignedProxyIp: false },
    });
    app.get("/test/non-auth-header-check", requireAuth(spyAuth), (_req, res) => {
      res.status(200).end();
    });

    const mgmtRes = await request(app)
      .get("/test/non-auth-header-check")
      .set(VERIFIED_CLIENT_IP_HEADER, "198.51.100.88");
    expect(mgmtRes.status).toBe(401);
    expect(observedNonAuthHeader).toBeUndefined();

    // Verify local /api/auth/* ignores spoofed forwarding & verified headers and falls back to socket IP.
    const capturedAuth = {
      api: auth.api,
      handler: async (webReq: Request) => {
        observedAuthHeader = webReq.headers.get(VERIFIED_CLIENT_IP_HEADER) ?? undefined;
        return Response.json({ ok: true });
      },
    } as unknown as ReturnType<typeof createAuth>;

    const localAuthApp = createApp({
      auth: capturedAuth,
      trustProxy: 1,
      authProxyClientIp: { requireSignedProxyIp: false },
    });

    const localRes = await request(localAuthApp)
      .get("/api/auth/ok")
      .set("X-Forwarded-For", "198.51.100.11")
      .set("X-Real-IP", "198.51.100.22")
      .set(VERIFIED_CLIENT_IP_HEADER, "198.51.100.33")
      .set(CLIENT_IP_HEADER, "198.51.100.44")
      .set(CLIENT_IP_TIMESTAMP_HEADER, "1700000000")
      .set(CLIENT_IP_SIGNATURE_HEADER, "v1=" + "a".repeat(64));

    expect(localRes.status).toBe(200);
    expect(observedAuthHeader).toBe("127.0.0.1");
  });
});

describe("Auth category rate limiting & middleware order in Express", () => {
  const SECRET_CURRENT = "production-client-ip-secret-32-bytes!!";
  const FIXED_NOW_MS = 1_700_000_000_000;

  it("enforces signature verification (403) before rate limiting and enforces Express limit ahead of Better Auth", async () => {
    const baseDb = makeDrizzleDatabase();
    const auth = createAuth(baseDb, getAuthConfig(fakeEnv()));
    const handlerSpy = vi.fn(auth.handler);
    const spyAuth = {
      api: auth.api,
      handler: handlerSpy,
    } as unknown as ReturnType<typeof createAuth>;

    const app = createApp({
      auth: spyAuth,
      authProxyClientIp: {
        requireSignedProxyIp: true,
        secret: SECRET_CURRENT,
        now: () => FIXED_NOW_MS,
        logWarning: vi.fn(),
      },
      authRateLimit: {
        now: () => FIXED_NOW_MS,
        categories: {
          signIn: { windowMs: 60_000, maxRequests: 2 },
        },
      },
    });

    // 1. Invalid/unsigned requests reject with 403 without consuming client quota or reaching Better Auth.
    const badUnsigned = await request(app)
      .post("/api/auth/sign-in/email")
      .send({ email: "user@example.com", password: "pw" });
    expect(badUnsigned.status).toBe(403);
    expect(badUnsigned.headers["ratelimit-limit"]).toBeUndefined();
    expect(handlerSpy).not.toHaveBeenCalled();

    const signFor = (ip: string, method: "POST" | "OPTIONS", pathname: string) => {
      const signed = signClientIpRequest({
        ip,
        method,
        pathname,
        secret: SECRET_CURRENT,
        nowMs: FIXED_NOW_MS,
      });
      if (!signed.ok) throw new Error("expected signed headers");
      return { ...signed.headers };
    };

    // 2. OPTIONS passes verification and consumes zero quota (while invalid OPTIONS is still 403).
    expect(
      (await request(app).options("/api/auth/sign-in/email")).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .options("/api/auth/sign-in/email")
          .set(signFor("203.0.113.10", "OPTIONS", "/api/auth/sign-in/email"))
      ).status,
    ).not.toBe(429);

    // 3. Two valid signed POST requests consume the 2-request quota and reach Better Auth.
    handlerSpy.mockClear();
    const valid1 = await request(app)
      .post("/api/auth/sign-in/email")
      .set(signFor("203.0.113.10", "POST", "/api/auth/sign-in/email"))
      .send({});
    expect(valid1.headers["ratelimit-limit"]).toBe("2");
    expect(valid1.headers["ratelimit-remaining"]).toBe("1");

    const valid2 = await request(app)
      .post("/api/auth/sign-in/email")
      .set(signFor("203.0.113.10", "POST", "/api/auth/sign-in/email"))
      .send({});
    expect(valid2.headers["ratelimit-remaining"]).toBe("0");
    expect(handlerSpy).toHaveBeenCalledTimes(2);

    // 4. 3rd signed POST hits Express 429 before Better Auth handler is invoked.
    const blocked = await request(app)
      .post("/api/auth/sign-in/email")
      .set(signFor("203.0.113.10", "POST", "/api/auth/sign-in/email"))
      .send({});
    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBe("60");
    expect(blocked.headers["cache-control"]).toBe("no-store");
    expect(handlerSpy).toHaveBeenCalledTimes(2);

    // 5. Distinct browser client IP still reaches Better Auth cleanly.
    const clientB = await request(app)
      .post("/api/auth/sign-in/email")
      .set(signFor("203.0.113.20", "POST", "/api/auth/sign-in/email"))
      .send({});
    expect(clientB.status).not.toBe(429);
    expect(clientB.headers["ratelimit-remaining"]).toBe("1");
    expect(handlerSpy).toHaveBeenCalledTimes(3);
  });

  it("proves Better Auth's built-in 3-per-10s rule is disabled and Express governs production requests", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    try {
      const auth = createAuth(
        makeDrizzleDatabase(),
        getAuthConfig(fakeEnv({ BETTER_AUTH_URL: "https://app.example.com" })),
      );
      const handlerSpy = vi.fn(async (req: Request) => auth.handler(req));
      const spyAuth = {
        api: auth.api,
        handler: handlerSpy,
      } as unknown as ReturnType<typeof createAuth>;

      const app = createApp({
        auth: spyAuth,
        authProxyClientIp: {
          requireSignedProxyIp: true,
          secret: SECRET_CURRENT,
          now: () => FIXED_NOW_MS,
          logWarning: vi.fn(),
        },
        authRateLimit: {
          now: () => FIXED_NOW_MS,
          // Default Express signIn limit is 15 per 60s.
        },
      });

      const signedHeaders = signClientIpRequest({
        ip: "203.0.113.55",
        method: "POST",
        pathname: "/api/auth/sign-in/email",
        secret: SECRET_CURRENT,
        nowMs: FIXED_NOW_MS,
      });
      if (!signedHeaders.ok) throw new Error("expected signed headers");

      // Send all 15 requests admitted by Express (> Better Auth's old 3/10s cap)
      // and assert Better Auth's real response status (400 validation error, never 429).
      for (let i = 0; i < 15; i += 1) {
        const res = await request(app)
          .post("/api/auth/sign-in/email")
          .set("Origin", "https://app.example.com")
          .set({ ...signedHeaders.headers })
          .send({});
        expect(res.status).toBe(400);
        expect(res.headers["ratelimit-limit"]).toBe("15");
        expect(res.headers["ratelimit-remaining"]).toBe(String(14 - i));
      }
      expect(handlerSpy).toHaveBeenCalledTimes(15);

      // 16th request is rejected by Express before Better Auth runs.
      const blocked = await request(app)
        .post("/api/auth/sign-in/email")
        .set("Origin", "https://app.example.com")
        .set({ ...signedHeaders.headers })
        .send({});
      expect(blocked.status).toBe(429);
      expect(blocked.headers["ratelimit-limit"]).toBe("15");
      expect(blocked.headers["ratelimit-remaining"]).toBe("0");
      expect(blocked.headers["retry-after"]).toBe("60");
      expect(handlerSpy).toHaveBeenCalledTimes(15);
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it("isolates local unsigned /api/auth/* by socket IP even when X-Forwarded-For is spoofed, leaving /mock unchanged", async () => {
    const auth = createAuth(makeDrizzleDatabase(), getAuthConfig(fakeEnv()));
    const handlerSpy = vi.fn(auth.handler);
    const spyAuth = {
      api: auth.api,
      handler: handlerSpy,
    } as unknown as ReturnType<typeof createAuth>;

    const app = createApp({
      auth: spyAuth,
      db: makeEmptyMockLookupDatabase(),
      trustProxy: 1,
      authProxyClientIp: { requireSignedProxyIp: false },
      authRateLimit: {
        now: () => FIXED_NOW_MS,
        categories: { general: { windowMs: 60_000, maxRequests: 2 } },
      },
      mockRateLimit: { windowMs: 60_000, maxRequests: 1, now: () => FIXED_NOW_MS },
    });

    // Different X-Forwarded-For headers from the same local socket share the 127.0.0.1 auth bucket.
    const r1 = await request(app)
      .get("/api/auth/ok")
      .set("X-Forwarded-For", "198.51.100.1");
    expect(r1.status).toBe(200);
    expect(r1.headers["ratelimit-remaining"]).toBe("1");

    const r2 = await request(app)
      .get("/api/auth/ok")
      .set("X-Forwarded-For", "198.51.100.2");
    expect(r2.status).toBe(200);
    expect(r2.headers["ratelimit-remaining"]).toBe("0");

    const r3 = await request(app)
      .get("/api/auth/ok")
      .set("X-Forwarded-For", "198.51.100.3");
    expect(r3.status).toBe(429);
    expect(handlerSpy).toHaveBeenCalledTimes(2);

    // /mock still uses Task 1A trustProxy: 1 behavior independently.
    const mockRes = await request(app)
      .get("/mock/ep_unknown")
      .set("X-Forwarded-For", "198.51.100.10");
    expect(mockRes.status).toBe(404);
    expect(mockRes.headers["ratelimit-limit"]).toBe("1");
    expect(mockRes.headers["ratelimit-remaining"]).toBe("0");
  });
});

describe("Database availability error responses", () => {
  /**
   * Errors flow through the real `/mock` router, whose rejection is forwarded to
   * the app-level error handler, so the test covers the actual middleware chain
   * instead of a route registered below the error handler.
   */
  function appWithFailingDatabase(error: unknown) {
    const failingDb = {
      select: () => ({
        from: () => ({
          where: () => Promise.reject(error),
        }),
      }),
    } as unknown as Database;

    return createTestApp({ db: failingDb });
  }

  function connectionRefusedError(): Error {
    return Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:5432"), {
      code: "ECONNREFUSED",
      errno: -111,
      syscall: "connect",
      address: "10.1.2.3",
      port: 5432,
    });
  }

  it("returns 503 with a generic body for a connection refusal", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(
      appWithFailingDatabase(connectionRefusedError()),
    ).get("/mock/ep_database_error");
    log.mockRestore();

    expect(response.status).toBe(503);
    expect(response.headers["content-type"]).toMatch(/application\/json/);
    expect(response.body).toEqual({
      error: "Service Unavailable",
      message: "Database temporarily unavailable",
    });

    const body = JSON.stringify(response.body);
    for (const fragment of [
      "ECONNREFUSED",
      "10.1.2.3",
      "5432",
      "postgresql://",
      "password",
      "secret",
    ]) {
      expect(body).not.toContain(fragment);
    }
  });

  it("logs a 503 with the error code only, never the driver message or host", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await request(appWithFailingDatabase(connectionRefusedError())).get(
      "/mock/ep_database_error",
    );

    const logged = log.mock.calls.flat().join(" ");
    log.mockRestore();

    expect(logged).toContain("ECONNREFUSED");
    expect(logged).not.toContain("connect ECONNREFUSED");
    expect(logged).not.toContain("10.1.2.3");
    expect(logged).not.toContain(":5432");
  });

  it.each([
    [
      "an administrator shutdown",
      Object.assign(
        new Error("terminating connection due to administrator command"),
        { severity: "FATAL", code: "57P01" },
      ),
    ],
    [
      "a crash shutdown",
      Object.assign(new Error("the database system is shutting down"), {
        severity: "FATAL",
        code: "57P02",
      }),
    ],
    [
      "exhausted connection slots",
      Object.assign(new Error("sorry, too many clients already"), {
        severity: "FATAL",
        code: "53300",
      }),
    ],
    [
      "a refused connection",
      Object.assign(new Error("connect ECONNREFUSED 10.1.2.3:5432"), {
        code: "ECONNREFUSED",
        errno: -111,
        syscall: "connect",
      }),
    ],
    ["a connect timeout", new Error("timeout expired")],
    [
      "a pool connection timeout",
      new Error("Connection terminated due to connection timeout", {
        cause: new Error("Connection terminated unexpectedly"),
      }),
    ],
    [
      "a dual-stack connection failure",
      Object.assign(
        new AggregateError(
          [
            Object.assign(new Error("connect ECONNREFUSED ::1:5432"), {
              code: "ECONNREFUSED",
              errno: -111,
              syscall: "connect",
            }),
            Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), {
              code: "ECONNREFUSED",
              errno: -111,
              syscall: "connect",
            }),
          ],
          "",
        ),
        { code: "ECONNREFUSED" },
      ),
    ],
    [
      "an unexpected connection termination",
      new Error("Connection terminated unexpectedly"),
    ],
  ])("returns 503 for %s", async (_label, error) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(appWithFailingDatabase(error)).get(
      "/mock/ep_database_error",
    );
    log.mockRestore();

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: "Service Unavailable",
      message: "Database temporarily unavailable",
    });
  });

  it.each([
    [
      "a unique constraint violation",
      Object.assign(
        new Error(
          'duplicate key value violates unique constraint "users_email_unique"',
        ),
        { severity: "ERROR", code: "23505", constraint: "users_email_unique" },
      ),
    ],
    [
      "an invalid SQL statement",
      Object.assign(new Error('syntax error at or near "selct"'), {
        severity: "ERROR",
        code: "42601",
      }),
    ],
    [
      "a missing relation",
      Object.assign(new Error('relation "missing" does not exist'), {
        severity: "ERROR",
        code: "42P01",
      }),
    ],
    [
      "an application error that reuses a SQLSTATE code",
      Object.assign(new Error("upload failed"), { code: "08006" }),
    ],
    ["an unrelated programming error", new Error("cannot read properties of undefined")],
  ])("keeps %s as a generic 500", async (_label, error) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await request(appWithFailingDatabase(error)).get(
      "/mock/ep_database_error",
    );
    log.mockRestore();

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: "Internal Server Error",
      message: "An unexpected error occurred",
    });
  });

  it("returns 504 for a statement timeout without driver details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const timeout = Object.assign(
      new Error("canceling statement due to statement timeout"),
      { severity: "ERROR", code: "57014" },
    );

    const response = await request(appWithFailingDatabase(timeout)).get(
      "/mock/ep_database_error",
    );
    log.mockRestore();

    expect(response.status).toBe(504);
    expect(response.body).toEqual({
      error: "Gateway Timeout",
      message: "The request timed out",
    });
    expect(JSON.stringify(response.body)).not.toContain("57014");
  });

  it("returns 503 when the pool cannot hand out a connection in time", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const poolTimeout = new Error("timeout exceeded when trying to connect");

    const response = await request(appWithFailingDatabase(poolTimeout)).get(
      "/mock/ep_database_error",
    );
    log.mockRestore();

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: "Service Unavailable",
      message: "Database temporarily unavailable",
    });
  });

  it("does not leak constraint names, SQL, or table details in a 500 response", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const violation = Object.assign(
      new Error(
        'duplicate key value violates unique constraint "users_email_unique"',
      ),
      { severity: "ERROR", code: "23505", constraint: "users_email_unique" },
    );

    const response = await request(appWithFailingDatabase(violation)).get(
      "/mock/ep_database_error",
    );
    log.mockRestore();

    const body = JSON.stringify(response.body);

    expect(body).not.toContain("users_email_unique");
    expect(body).not.toContain("duplicate key");
    expect(body).not.toContain("23505");
  });
});
