import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createMockRateLimiter } from "./rate-limit.middleware.js";

function createRateLimitedApp(options: Parameters<typeof createMockRateLimiter>[0]) {
  const app = express();
  const limiter = createMockRateLimiter(options);
  const handler = vi.fn((req, res) => {
    if (req.method.toUpperCase() === "HEAD") {
      res.status(200).end();
      return;
    }
    res.status(200).json({ ok: true });
  });

  app.use("/mock", limiter, handler);
  return { app, limiter, handler };
}

describe("createMockRateLimiter", () => {
  it("admits requests below the limit and sets RateLimit headers", async () => {
    let nowMs = 10_000;
    const { app, handler } = createRateLimitedApp({
      windowMs: 60_000,
      maxRequests: 3,
      now: () => nowMs,
    });

    const r1 = await request(app).get("/mock/test");
    expect(r1.status).toBe(200);
    expect(r1.headers["ratelimit-limit"]).toBe("3");
    expect(r1.headers["ratelimit-remaining"]).toBe("2");
    expect(r1.headers["ratelimit-reset"]).toBe("60");
    expect(r1.headers["retry-after"]).toBeUndefined();

    nowMs += 10_000;
    const r2 = await request(app).get("/mock/test");
    expect(r2.status).toBe(200);
    expect(r2.headers["ratelimit-limit"]).toBe("3");
    expect(r2.headers["ratelimit-remaining"]).toBe("1");
    expect(r2.headers["ratelimit-reset"]).toBe("50");

    const r3 = await request(app).get("/mock/test");
    expect(r3.status).toBe(200);
    expect(r3.headers["ratelimit-limit"]).toBe("3");
    expect(r3.headers["ratelimit-remaining"]).toBe("0");
    expect(r3.headers["ratelimit-reset"]).toBe("50");

    expect(handler).toHaveBeenCalledTimes(3);
  });

  it("rejects requests exceeding the limit with HTTP 429 and does not increment past maxRequests", async () => {
    let nowMs = 1_000;
    const { app, limiter, handler } = createRateLimitedApp({
      windowMs: 10_000,
      maxRequests: 2,
      now: () => nowMs,
      keyGenerator: () => "203.0.113.5",
    });

    await request(app).get("/mock/item");
    await request(app).get("/mock/item");
    expect(handler).toHaveBeenCalledTimes(2);

    nowMs += 2_500; // 7,500 ms left -> Retry-After: 8
    const r3 = await request(app).get("/mock/item");
    expect(r3.status).toBe(429);
    expect(r3.body).toEqual({
      error: "Too Many Requests",
      message: "Too many mock requests, please try again later",
    });
    expect(r3.headers["ratelimit-limit"]).toBe("2");
    expect(r3.headers["ratelimit-remaining"]).toBe("0");
    expect(r3.headers["ratelimit-reset"]).toBe("8");
    expect(r3.headers["retry-after"]).toBe("8");

    // Repeated rejected requests must never invoke downstream handler or inflate internal count
    for (let i = 0; i < 5; i += 1) {
      const blocked = await request(app).get("/mock/item");
      expect(blocked.status).toBe(429);
    }
    expect(handler).toHaveBeenCalledTimes(2);

    const peek = limiter.store?.consume("203.0.113.5");
    expect(peek?.allowed).toBe(false);
    expect(peek?.count).toBe(2);
  });

  it("recovers cleanly after the fixed window expires", async () => {
    let nowMs = 50_000;
    const { app, handler } = createRateLimitedApp({
      windowMs: 5_000,
      maxRequests: 1,
      now: () => nowMs,
    });

    const r1 = await request(app).get("/mock/item");
    expect(r1.status).toBe(200);

    const r2 = await request(app).get("/mock/item");
    expect(r2.status).toBe(429);
    expect(r2.headers["retry-after"]).toBe("5");

    // Advance exactly to reset boundary
    nowMs = 55_000;
    const r3 = await request(app).get("/mock/item");
    expect(r3.status).toBe(200);
    expect(r3.headers["ratelimit-remaining"]).toBe("0");
    expect(r3.headers["ratelimit-reset"]).toBe("5");
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("calculates Retry-After accurately using ceiling seconds (minimum 1)", async () => {
    let nowMs = 0;
    const { app } = createRateLimitedApp({
      windowMs: 2_000,
      maxRequests: 1,
      now: () => nowMs,
    });

    await request(app).get("/mock/item");

    nowMs = 1_900; // 100 ms remaining -> rounds up to 1s
    const subSecond = await request(app).get("/mock/item");
    expect(subSecond.status).toBe(429);
    expect(subSecond.headers["retry-after"]).toBe("1");
    expect(subSecond.headers["ratelimit-reset"]).toBe("1");

    let clock = 10_000;
    const { app: app2 } = createRateLimitedApp({
      windowMs: 10_000,
      maxRequests: 1,
      now: () => clock,
    });
    await request(app2).get("/mock/item");
    clock = 18_499; // 1,501 ms remaining -> rounds up to 2s
    const multiSecond = await request(app2).get("/mock/item");
    expect(multiSecond.status).toBe(429);
    expect(multiSecond.headers["retry-after"]).toBe("2");
    expect(multiSecond.headers["ratelimit-reset"]).toBe("2");
  });

  it("suppresses response body on HEAD requests rejected with HTTP 429", async () => {
    const { app } = createRateLimitedApp({
      windowMs: 60_000,
      maxRequests: 1,
      now: () => 1_000,
    });

    const r1 = await request(app).head("/mock/item");
    expect(r1.status).toBe(200);

    const r2 = await request(app).head("/mock/item");
    expect(r2.status).toBe(429);
    expect(r2.text).toBeUndefined();
    expect(r2.body).toEqual({});
    expect(r2.headers["ratelimit-limit"]).toBe("1");
    expect(r2.headers["ratelimit-remaining"]).toBe("0");
    expect(r2.headers["retry-after"]).toBe("60");
  });

  it("cleans up expired entries before evicting active keys and enforces bounded memory", async () => {
    let nowMs = 1_000;
    let currentKey = "ip-1";
    const { app, limiter } = createRateLimitedApp({
      windowMs: 5_000,
      maxRequests: 2,
      maxTrackedKeys: 3,
      now: () => nowMs,
      keyGenerator: () => currentKey,
    });

    currentKey = "expired-1";
    await request(app).get("/mock/a");
    currentKey = "expired-2";
    await request(app).get("/mock/a");

    nowMs = 4_000;
    currentKey = "active-3";
    await request(app).get("/mock/a"); // second request still active past t=6_000
    await request(app).get("/mock/a"); // active-3 is now at 2/2 (exhausted)

    expect(limiter.store?.size()).toBe(3);

    // Move to t=6_500: expired-1 and expired-2 have expired (resetAtMs=6_000 <= 6_500),
    // while active-3 (resetAtMs=9_000) is still active.
    nowMs = 6_500;
    currentKey = "new-4";
    await request(app).get("/mock/a");

    // Expired entries were pruned cleanly; store size stays <= maxTrackedKeys (2 remaining: active-3 + new-4)
    expect(limiter.store?.size()).toBe(2);

    // Verify active-3 was preserved and remains exhausted
    currentKey = "active-3";
    const blocked = await request(app).get("/mock/a");
    expect(blocked.status).toBe(429);
  });

  it("evicts oldest live keys FIFO when maxTrackedKeys is reached under active unique-IP churn", async () => {
    let currentKey = "ip-0";
    const { app, limiter } = createRateLimitedApp({
      windowMs: 60_000,
      maxRequests: 1,
      maxTrackedKeys: 3,
      now: () => 10_000,
      keyGenerator: () => currentKey,
    });

    // Saturate ip-1, ip-2, ip-3 inside the same active window
    for (const ip of ["ip-1", "ip-2", "ip-3"]) {
      currentKey = ip;
      const res = await request(app).get("/mock/x");
      expect(res.status).toBe(200);
    }
    expect(limiter.store?.size()).toBe(3);

    // Insert 4th unique active IP -> ip-1 (oldest live entry) must be evicted FIFO
    currentKey = "ip-4";
    const r4 = await request(app).get("/mock/x");
    expect(r4.status).toBe(200);
    expect(limiter.store?.size()).toBe(3);

    // ip-2 and ip-3 are still retained & exhausted; wait: querying ip-3 stays 429 without inserting!
    currentKey = "ip-3";
    expect((await request(app).get("/mock/x")).status).toBe(429);

    // Because ip-1 was evicted FIFO, sending from ip-1 starts a fresh counter (documented trade-off)
    currentKey = "ip-1";
    expect((await request(app).get("/mock/x")).status).toBe(200);
    expect(limiter.store?.size()).toBe(3);
  });

  it("acts as a transparent no-op when disabled for tests", async () => {
    const { app, limiter, handler } = createRateLimitedApp({
      enabled: false,
      maxRequests: 1,
      windowMs: 60_000,
    });

    expect(limiter.store).toBeNull();

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).get("/mock/any");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBeUndefined();
      expect(res.headers["retry-after"]).toBeUndefined();
    }
    expect(handler).toHaveBeenCalledTimes(5);
  });

  it("rejects non-positive, fractional, and NaN rate-limiter parameters when enabled", () => {
    expect(() => createMockRateLimiter({ windowMs: 0 })).toThrow(
      "windowMs must be a positive integer",
    );
    expect(() => createMockRateLimiter({ windowMs: 1.5 })).toThrow(
      "windowMs must be a positive integer",
    );
    expect(() => createMockRateLimiter({ windowMs: Number.NaN })).toThrow(
      "windowMs must be a positive integer",
    );

    expect(() => createMockRateLimiter({ maxRequests: -5 })).toThrow(
      "maxRequests must be a positive integer",
    );
    expect(() => createMockRateLimiter({ maxRequests: 2.5 })).toThrow(
      "maxRequests must be a positive integer",
    );
    expect(() => createMockRateLimiter({ maxRequests: Number.NaN })).toThrow(
      "maxRequests must be a positive integer",
    );

    expect(() => createMockRateLimiter({ maxTrackedKeys: 0 })).toThrow(
      "maxTrackedKeys must be a positive integer",
    );
    expect(() => createMockRateLimiter({ maxTrackedKeys: 3.1 })).toThrow(
      "maxTrackedKeys must be a positive integer",
    );
    expect(() => createMockRateLimiter({ maxTrackedKeys: Number.NaN })).toThrow(
      "maxTrackedKeys must be a positive integer",
    );
  });

  it("falls back safely to the shared 'unknown' bucket when req.ip is missing, empty, or whitespace", async () => {
    let simulatedIp: string | undefined;
    const app = express();
    const limiter = createMockRateLimiter({
      windowMs: 60_000,
      maxRequests: 3,
      now: () => 5_000,
    });

    app.use("/mock", (req, _res, next) => {
      Object.defineProperty(req, "ip", {
        configurable: true,
        get: () => simulatedIp,
      });
      next();
    });
    app.use("/mock", limiter, (_req, res) => {
      res.status(200).json({ ok: true });
    });

    simulatedIp = undefined;
    const missingIpRes = await request(app).get("/mock/a");
    expect(missingIpRes.status).toBe(200);
    expect(missingIpRes.headers["ratelimit-remaining"]).toBe("2");

    simulatedIp = "";
    const emptyIpRes = await request(app).get("/mock/a");
    expect(emptyIpRes.status).toBe(200);
    expect(emptyIpRes.headers["ratelimit-remaining"]).toBe("1");

    simulatedIp = "   ";
    const whitespaceIpRes = await request(app).get("/mock/a");
    expect(whitespaceIpRes.status).toBe(200);
    expect(whitespaceIpRes.headers["ratelimit-remaining"]).toBe("0");

    // A 4th request across any empty/missing/whitespace value hits 429 on the shared "unknown" key
    simulatedIp = undefined;
    const blockedRes = await request(app).get("/mock/a");
    expect(blockedRes.status).toBe(429);
    expect(limiter.store?.size()).toBe(1);
  });
});
