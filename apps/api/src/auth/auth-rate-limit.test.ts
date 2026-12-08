import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_AUTH_RATE_LIMIT_RULES,
  classifyAuthRequestCategory,
  createAuthRateLimiter,
  type AuthRateLimitOptions,
} from "./auth-rate-limit.middleware.js";
import { VERIFIED_CLIENT_IP_HEADER } from "./client-ip-signature.js";

function createTestRateLimitedApp(options: AuthRateLimitOptions = {}) {
  const app = express();
  const limiter = createAuthRateLimiter(options);
  let observedVerifiedIpHeader: string | string[] | undefined;

  const downstream = vi.fn((req, res) => {
    observedVerifiedIpHeader = req.headers[VERIFIED_CLIENT_IP_HEADER];
    if (req.method.toUpperCase() === "HEAD") {
      res.status(200).end();
      return;
    }
    res.status(200).json({ ok: true });
  });

  app.all("/api/auth/*splat", limiter, downstream);
  return {
    app,
    limiter,
    downstream,
    getObservedVerifiedIpHeader: () => observedVerifiedIpHeader,
  };
}

describe("classifyAuthRequestCategory", () => {
  it("maps Better Auth endpoints to their expected policy categories", () => {
    const cases: Array<[string, ReturnType<typeof classifyAuthRequestCategory>]> = [
      ["/api/auth/sign-in/email", "signIn"],
      ["/api/auth/sign-in/social", "signIn"],
      ["/api/auth/sign-in", "signIn"],
      ["/api/auth/callback/google?code=123", "signIn"],
      ["/api/auth/sign-in/email/", "signIn"],
      ["/api/auth//sign-in/email", "signIn"],
      ["/api/auth/SIGN-IN/EMAIL", "signIn"],
      ["/api/auth/sign-up/email", "signUp"],
      ["/api/auth/sign-up", "signUp"],
      ["/api/auth/request-password-reset", "sensitive"],
      ["/api/auth/reset-password", "sensitive"],
      ["/api/auth/reset-password/token-123", "sensitive"],
      ["/api/auth/forget-password", "sensitive"],
      ["/api/auth/send-verification-email", "sensitive"],
      ["/api/auth/verify-email", "sensitive"],
      ["/api/auth/change-password", "sensitive"],
      ["/api/auth/change-email", "sensitive"],
      ["/api/auth/delete-user", "sensitive"],
      ["/api/auth/delete-user/callback", "sensitive"],
      ["/api/auth/verify-password", "sensitive"],
      ["/api/auth/link-social", "sensitive"],
      ["/api/auth/unlink-account", "sensitive"],
      ["/api/auth/get-session", "general"],
      ["/api/auth/sign-out", "general"],
      ["/api/auth/ok", "general"],
      ["/api/auth/unknown-route", "general"],
      // Ensure non-exact prefix/substring paths do not get misclassified.
      ["/api/auth/sign-in-report", "general"],
      ["/api/auth/callback-status", "general"],
      ["/api/auth/reset-password-help", "general"],
    ];

    for (const [originalUrl, expected] of cases) {
      const req = { originalUrl, url: originalUrl } as express.Request;
      expect(classifyAuthRequestCategory(req)).toBe(expected);
    }
  });
});

describe("createAuthRateLimiter", () => {
  it("enforces exact default limits for signIn (15/60s), signUp (10/300s), sensitive (10/300s), and general (120/60s)", async () => {
    expect(DEFAULT_AUTH_RATE_LIMIT_RULES).toEqual({
      signIn: { windowMs: 60_000, maxRequests: 15 },
      signUp: { windowMs: 300_000, maxRequests: 10 },
      sensitive: { windowMs: 300_000, maxRequests: 10 },
      general: { windowMs: 60_000, maxRequests: 120 },
    });

    let nowMs = 1_000_000;
    const { app, downstream } = createTestRateLimitedApp({ now: () => nowMs });

    // 1. signIn: 15 allowed, 16th 429
    for (let i = 0; i < 15; i += 1) {
      const res = await request(app)
        .post("/api/auth/sign-in/email")
        .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBe("15");
      expect(res.headers["ratelimit-remaining"]).toBe(String(14 - i));
    }
    const blockedSignIn = await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
    expect(blockedSignIn.status).toBe(429);
    expect(blockedSignIn.headers["retry-after"]).toBe("60");
    expect(blockedSignIn.headers["cache-control"]).toBe("no-store");
    expect(blockedSignIn.headers["ratelimit-limit"]).toBe("15");
    expect(blockedSignIn.headers["ratelimit-remaining"]).toBe("0");
    expect(blockedSignIn.headers["ratelimit-reset"]).toBe("60");

    // 2. signUp (same IP): independent bucket -> 10 allowed, 11th 429
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post("/api/auth/sign-up/email")
        .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBe("10");
    }
    const blockedSignUp = await request(app)
      .post("/api/auth/sign-up/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
    expect(blockedSignUp.status).toBe(429);
    expect(blockedSignUp.headers["retry-after"]).toBe("300");

    // 3. sensitive (same IP): independent bucket -> 10 allowed, 11th 429
    for (let i = 0; i < 10; i += 1) {
      const res = await request(app)
        .post("/api/auth/request-password-reset")
        .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
      expect(res.status).toBe(200);
    }
    const blockedSensitive = await request(app)
      .post("/api/auth/change-password")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
    expect(blockedSensitive.status).toBe(429);
    expect(blockedSensitive.headers["retry-after"]).toBe("300");

    // 4. general (same IP): independent bucket -> 120 allowed, 121st 429
    for (let i = 0; i < 120; i += 1) {
      const res = await request(app)
        .get("/api/auth/get-session")
        .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBe("120");
    }
    const blockedGeneral = await request(app)
      .get("/api/auth/get-session")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
    expect(blockedGeneral.status).toBe(429);
    expect(blockedGeneral.headers["retry-after"]).toBe("60");

    expect(downstream).toHaveBeenCalledTimes(15 + 10 + 10 + 120);

    // After 60s, signIn & general reset while signUp (300s) remains blocked.
    nowMs += 60_000;
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10")
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post("/api/auth/sign-up/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10")
      ).status,
    ).toBe(429);
  });

  it("isolates buckets per IPv4 and groups IPv6 addresses by /64 prefix without altering x-shadowapi-verified-ip", async () => {
    const { app, getObservedVerifiedIpHeader } = createTestRateLimitedApp({
      now: () => 5_000,
      categories: { signIn: { windowMs: 60_000, maxRequests: 2 } },
    });

    // Two distinct IPv6 addresses within the same /64 prefix share a 2-request bucket.
    const r1 = await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "2001:db8:0:1::42");
    expect(r1.status).toBe(200);
    expect(getObservedVerifiedIpHeader()).toBe("2001:db8:0:1::42");

    const r2 = await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "2001:db8:0:1:abcd::99");
    expect(r2.status).toBe(200);
    expect(getObservedVerifiedIpHeader()).toBe("2001:db8:0:1:abcd::99");

    const r3 = await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "2001:db8:0:1::7");
    expect(r3.status).toBe(429);

    // Different /64 prefix and different IPv4 remain unaffected.
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "2001:db8:0:2::1")
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.99")
      ).status,
    ).toBe(200);
  });

  it("fails closed with 403 when x-shadowapi-verified-ip is missing or non-canonical, never trusting X-Forwarded-For", async () => {
    const { app, downstream } = createTestRateLimitedApp({ now: () => 5_000 });

    const missing = await request(app)
      .post("/api/auth/sign-in/email")
      .set("X-Forwarded-For", "203.0.113.10");
    expect(missing.status).toBe(403);
    expect(missing.headers["cache-control"]).toBe("no-store");

    const nonCanonical = await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "::ffff:203.0.113.10");
    expect(nonCanonical.status).toBe(403);

    const headMissing = await request(app).head("/api/auth/get-session");
    expect(headMissing.status).toBe(403);
    expect(headMissing.text).toBeUndefined();

    expect(downstream).not.toHaveBeenCalled();
  });

  it("allows OPTIONS without consuming quota and suppresses body on HEAD 429", async () => {
    const { app, downstream, limiter } = createTestRateLimitedApp({
      now: () => 5_000,
      categories: { signIn: { windowMs: 60_000, maxRequests: 1 } },
    });

    // Repeated OPTIONS pass and consume zero quota.
    for (let i = 0; i < 5; i += 1) {
      const optRes = await request(app)
        .options("/api/auth/sign-in/email")
        .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
      expect(optRes.status).toBe(200);
      expect(optRes.headers["ratelimit-limit"]).toBeUndefined();
    }
    expect(limiter.stores?.signIn.size()).toBe(0);

    // 1st POST consumes quota; 2nd HEAD hits 429 without body.
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10")
      ).status,
    ).toBe(200);

    const headBlocked = await request(app)
      .head("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.10");
    expect(headBlocked.status).toBe(429);
    expect(headBlocked.text).toBeUndefined();
    expect(headBlocked.body).toEqual({});
    expect(headBlocked.headers["retry-after"]).toBe("60");
    expect(headBlocked.headers["cache-control"]).toBe("no-store");
    expect(headBlocked.headers["ratelimit-remaining"]).toBe("0");

    expect(downstream).toHaveBeenCalledTimes(6);
  });

  it("bounds memory per store with lazy expiration and FIFO eviction", async () => {
    let nowMs = 1_000;
    const { app, limiter } = createTestRateLimitedApp({
      maxTrackedKeys: 2,
      now: () => nowMs,
      categories: { signIn: { windowMs: 5_000, maxRequests: 1 } },
    });

    await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.1");
    nowMs = 4_000;
    await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.2");
    expect(limiter.stores?.signIn.size()).toBe(2);

    // At t=6_500, 203.0.113.1 expired (resetAtMs=6_000), while 203.0.113.2 is active (resetAtMs=9_000).
    nowMs = 6_500;
    await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.3");
    expect(limiter.stores?.signIn.size()).toBe(2);
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.2")
      ).status,
    ).toBe(429);

    // Adding a 3rd active key within the same window evicts oldest live entry (203.0.113.2) FIFO.
    await request(app)
      .post("/api/auth/sign-in/email")
      .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.4");
    expect(limiter.stores?.signIn.size()).toBe(2);
    expect(
      (
        await request(app)
          .post("/api/auth/sign-in/email")
          .set(VERIFIED_CLIENT_IP_HEADER, "203.0.113.2")
      ).status,
    ).toBe(200);
  });

  it("validates invalid configuration and supports enabled: false for tests", async () => {
    expect(() => createAuthRateLimiter({ maxTrackedKeys: 0 })).toThrow(
      "maxTrackedKeys must be a positive integer",
    );
    expect(() =>
      createAuthRateLimiter({ categories: { signIn: { windowMs: -1 } } }),
    ).toThrow("authRateLimit.signIn.windowMs must be a positive integer");
    expect(() =>
      createAuthRateLimiter({ categories: { signUp: { maxRequests: 1.5 } } }),
    ).toThrow("authRateLimit.signUp.maxRequests must be a positive integer");

    const { app, limiter, downstream } = createTestRateLimitedApp({
      enabled: false,
      categories: { signIn: { windowMs: 60_000, maxRequests: 1 } },
    });
    expect(limiter.stores).toBeNull();

    for (let i = 0; i < 4; i += 1) {
      const res = await request(app).post("/api/auth/sign-in/email");
      expect(res.status).toBe(200);
      expect(res.headers["ratelimit-limit"]).toBeUndefined();
    }
    expect(downstream).toHaveBeenCalledTimes(4);
  });
});
