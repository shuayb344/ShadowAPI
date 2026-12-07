import { describe, expect, it } from "vitest";

import {
  DEFAULT_MOCK_RATE_LIMIT_MAX,
  DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS,
  DEFAULT_TRUST_PROXY_HOPS,
  getMockRateLimitConfig,
  getPort,
  getTrustProxyHops,
  resolveTrustProxySetting,
} from "./server-config.js";

describe("getPort", () => {
  it("returns 3001 when PORT is undefined", () => {
    expect(getPort({})).toBe(3001);
  });

  it.each([
    ["1", 1],
    ["3001", 3001],
    ["65535", 65535],
    [" 8080 ", 8080],
  ])("parses valid PORT %j as %d", (rawPort, expected) => {
    expect(getPort({ PORT: rawPort })).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "abc",
    "3001px",
    "0",
    "-1",
    "3001.5",
    "65536",
    "999999",
    "0x100",
    "1e3",
  ])("rejects invalid PORT %j", (rawPort) => {
    expect(() => getPort({ PORT: rawPort })).toThrow(
      "PORT must be an integer between 1 and 65535",
    );
  });
});

describe("getTrustProxyHops", () => {
  it("returns 0 by default when TRUST_PROXY_HOPS is undefined", () => {
    expect(getTrustProxyHops({})).toBe(DEFAULT_TRUST_PROXY_HOPS);
    expect(getTrustProxyHops({})).toBe(0);
  });

  it.each([
    ["0", 0],
    ["1", 1],
    [" 2 ", 2],
    ["10", 10],
  ])("parses valid TRUST_PROXY_HOPS %j as %d", (rawHops, expected) => {
    expect(getTrustProxyHops({ TRUST_PROXY_HOPS: rawHops })).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "true",
    "false",
    "loopback",
    "-1",
    "11",
    "1.5",
    "0x1",
    "1e1",
    "1hop",
  ])("rejects invalid TRUST_PROXY_HOPS %j", (rawHops) => {
    expect(() => getTrustProxyHops({ TRUST_PROXY_HOPS: rawHops })).toThrow(
      "TRUST_PROXY_HOPS must be an integer between 0 and 10",
    );
  });
});

describe("resolveTrustProxySetting", () => {
  it("maps 0 hops to false and positive hops 1..10 to the integer hop count", () => {
    expect(resolveTrustProxySetting(0)).toBe(false);
    expect(resolveTrustProxySetting(1)).toBe(1);
    expect(resolveTrustProxySetting(10)).toBe(10);
  });

  it.each([-1, 11, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects out-of-range or non-integer hop count %j",
    (hops) => {
      expect(() => resolveTrustProxySetting(hops)).toThrow(
        "TRUST_PROXY_HOPS must be an integer between 0 and 10",
      );
    },
  );
});

describe("getMockRateLimitConfig", () => {
  it("returns default windowMs and maxRequests when env vars are undefined", () => {
    expect(getMockRateLimitConfig({})).toEqual({
      windowMs: DEFAULT_MOCK_RATE_LIMIT_WINDOW_MS,
      maxRequests: DEFAULT_MOCK_RATE_LIMIT_MAX,
    });
    expect(getMockRateLimitConfig({})).toEqual({
      windowMs: 60_000,
      maxRequests: 240,
    });
  });

  it.each([
    ["1000", "1", { windowMs: 1_000, maxRequests: 1 }],
    [" 60000 ", " 240 ", { windowMs: 60_000, maxRequests: 240 }],
    ["3600000", "100000", { windowMs: 3_600_000, maxRequests: 100_000 }],
  ])(
    "parses valid boundary and trimmed rate-limit config (%j, %j)",
    (windowMs, maxRequests, expected) => {
      expect(
        getMockRateLimitConfig({
          MOCK_RATE_LIMIT_WINDOW_MS: windowMs,
          MOCK_RATE_LIMIT_MAX: maxRequests,
        }),
      ).toEqual(expected);
    },
  );

  it.each(["", "   ", "0", "999", "3600001", "-1000", "1000.5", "abc", "1e4"])(
    "rejects invalid MOCK_RATE_LIMIT_WINDOW_MS %j",
    (rawWindow) => {
      expect(() =>
        getMockRateLimitConfig({ MOCK_RATE_LIMIT_WINDOW_MS: rawWindow }),
      ).toThrow(
        "MOCK_RATE_LIMIT_WINDOW_MS must be an integer between 1000 and 3600000",
      );
    },
  );

  it.each(["", "   ", "0", "100001", "-1", "10.5", "abc", "1e2"])(
    "rejects invalid MOCK_RATE_LIMIT_MAX %j",
    (rawMax) => {
      expect(() =>
        getMockRateLimitConfig({ MOCK_RATE_LIMIT_MAX: rawMax }),
      ).toThrow("MOCK_RATE_LIMIT_MAX must be an integer between 1 and 100000");
    },
  );
});
