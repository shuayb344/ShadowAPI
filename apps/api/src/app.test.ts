import { drizzle } from "drizzle-orm/node-postgres";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "./app.js";
import { createAuth } from "./auth/auth.js";
import { getAuthConfig } from "./auth/config.js";
import type { Database } from "./db/client.js";
import * as schema from "./db/schema.js";

function fakeEnv(overrides?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return {
    BETTER_AUTH_URL: "http://localhost:3000",
    BETTER_AUTH_SECRET: "a-test-secret-value",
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
    expect(response.body).toEqual({ status: "ok", service: "shadowapi-api" });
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
    expect(authOkRes.headers["ratelimit-limit"]).toBeUndefined();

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
