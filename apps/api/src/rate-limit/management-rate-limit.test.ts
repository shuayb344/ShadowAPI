import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";

import {
  DEFAULT_MANAGEMENT_RATE_LIMIT_MAX,
  DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
  MANAGEMENT_RATE_LIMIT_MESSAGE,
  createManagementRateLimiter,
} from "./management-rate-limit.middleware.js";

function appFor(
  options: Parameters<typeof createManagementRateLimiter>[0],
  userHeader = "x-test-user",
) {
  const limiter = createManagementRateLimiter(options);
  const app = express();

  app.use((req, _res, next) => {
    const value = req.header(userHeader);
    if (value) {
      Object.assign(req, { user: { id: value } });
    }
    next();
  });
  app.get("/limited", limiter, (_req, res) => res.json({ ok: true }));

  return { app, limiter };
}

describe("management rate limiter", () => {
  it("defaults to 600 requests per 60-second window", () => {
    expect(DEFAULT_MANAGEMENT_RATE_LIMIT_MAX).toBe(600);
    expect(DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS).toBe(60_000);
  });

  it("admits requests up to the limit and rejects the next one per user", async () => {
    const { app } = appFor({ maxRequests: 2, windowMs: 60_000 });

    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);
    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);

    const rejected = await request(app)
      .get("/limited")
      .set("x-test-user", "a");

    expect(rejected.status).toBe(429);
    expect(rejected.body).toEqual({
      error: "Too Many Requests",
      message: MANAGEMENT_RATE_LIMIT_MESSAGE,
    });
    expect(rejected.headers["retry-after"]).toBe("60");
    expect(rejected.headers["ratelimit-limit"]).toBe("2");
    expect(rejected.headers["ratelimit-remaining"]).toBe("0");
    expect(rejected.headers["ratelimit-reset"]).toBe("60");
  });

  it("isolates users behind a shared address", async () => {
    const { app } = appFor({ maxRequests: 1, windowMs: 60_000 });

    await request(app).get("/limited").set("x-test-user", "user-a");
    expect((await request(app).get("/limited").set("x-test-user", "user-a")).status).toBe(429);
    expect((await request(app).get("/limited").set("x-test-user", "user-b")).status).toBe(200);
  });

  it("passes through requests without an authenticated user", async () => {
    const { app } = appFor({ maxRequests: 1, windowMs: 60_000 });

    expect((await request(app).get("/limited")).status).toBe(200);
    expect((await request(app).get("/limited")).status).toBe(200);
  });

  it("resets after the window elapses", async () => {
    let now = 1_000;
    const { app } = appFor({ maxRequests: 1, windowMs: 1_000, now: () => now });

    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);
    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(429);

    now += 1_000;

    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);
  });

  it("keeps storage bounded by maxTrackedKeys", async () => {
    const { app, limiter } = appFor({
      maxRequests: 1,
      maxTrackedKeys: 3,
    });

    for (const id of ["a", "b", "c", "d", "e"]) {
      await request(app).get("/limited").set("x-test-user", id);
    }

    expect(limiter.store?.size()).toBeLessThanOrEqual(3);
  });

  it("can be disabled for test fixtures", async () => {
    const { app } = appFor({ enabled: false, maxRequests: 1 });

    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);
    expect((await request(app).get("/limited").set("x-test-user", "a")).status).toBe(200);
  });

  it("rejects invalid configuration", () => {
    expect(() => createManagementRateLimiter({ maxRequests: 0 })).toThrow(
      "maxRequests must be a positive integer",
    );
    expect(() => createManagementRateLimiter({ windowMs: 1.5 })).toThrow(
      "windowMs must be a positive integer",
    );
  });
});
