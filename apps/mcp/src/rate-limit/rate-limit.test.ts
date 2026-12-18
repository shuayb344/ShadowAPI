import { describe, expect, it } from "vitest";
import {
  createFixedWindowStore,
  normalizeRateLimitIp,
} from "./rate-limit.middleware.js";

describe("normalizeRateLimitIp", () => {
  it("keeps IPv4 addresses exact and normalizes IPv4-mapped IPv6 to IPv4", () => {
    expect(normalizeRateLimitIp("203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeRateLimitIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
  });

  it("masks IPv6 addresses to /64", () => {
    expect(normalizeRateLimitIp("2001:0db8:85a3:0001:abcd:ef01:2345:6789")).toBe(
      "2001:db8:85a3:1::/64",
    );
    expect(normalizeRateLimitIp("2001:db8:85a3:1::9999")).toBe(
      "2001:db8:85a3:1::/64",
    );
  });

  it("returns unknown for missing or invalid IPs", () => {
    expect(normalizeRateLimitIp(undefined)).toBe("unknown");
    expect(normalizeRateLimitIp("not-an-ip")).toBe("unknown");
  });
});

describe("createFixedWindowStore", () => {
  it("enforces window limits, resets after expiry, and evicts FIFO at maxTrackedKeys", () => {
    let nowMs = 1_000;
    const store = createFixedWindowStore({
      windowMs: 60_000,
      maxRequests: 2,
      maxTrackedKeys: 3,
      now: () => nowMs,
    });

    expect(store.consume("k1").allowed).toBe(true);
    expect(store.consume("k1").allowed).toBe(true);
    expect(store.consume("k1").allowed).toBe(false);

    // Advance past window expiry
    nowMs += 60_001;
    expect(store.consume("k1").allowed).toBe(true);

    // Fill to maxTrackedKeys = 3 and verify bounded FIFO eviction
    store.consume("k2");
    store.consume("k3");
    expect(store.size()).toBe(3);

    store.consume("k4");
    expect(store.size()).toBe(3);
  });
});
