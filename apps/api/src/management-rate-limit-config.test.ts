import { describe, expect, it } from "vitest";

import {
  DEFAULT_MANAGEMENT_RATE_LIMIT_MAX,
  DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS,
  getManagementRateLimitConfig,
} from "./server-config.js";

describe("getManagementRateLimitConfig", () => {
  it("defaults to 600 requests per 60 seconds", () => {
    expect(getManagementRateLimitConfig({})).toEqual({
      windowMs: 60_000,
      maxRequests: 600,
    });
    expect(DEFAULT_MANAGEMENT_RATE_LIMIT_MAX).toBe(600);
    expect(DEFAULT_MANAGEMENT_RATE_LIMIT_WINDOW_MS).toBe(60_000);
  });

  it("accepts validated overrides", () => {
    expect(
      getManagementRateLimitConfig({
        MANAGEMENT_RATE_LIMIT_WINDOW_MS: "120000",
        MANAGEMENT_RATE_LIMIT_MAX: "1200",
      }),
    ).toEqual({ windowMs: 120_000, maxRequests: 1_200 });
  });

  it.each([
    ["MANAGEMENT_RATE_LIMIT_WINDOW_MS", "999"],
    ["MANAGEMENT_RATE_LIMIT_WINDOW_MS", "3600001"],
    ["MANAGEMENT_RATE_LIMIT_WINDOW_MS", "abc"],
    ["MANAGEMENT_RATE_LIMIT_MAX", "0"],
    ["MANAGEMENT_RATE_LIMIT_MAX", "100001"],
    ["MANAGEMENT_RATE_LIMIT_MAX", "1.5"],
  ])("rejects %s=%s", (name, value) => {
    expect(() =>
      getManagementRateLimitConfig({ [name]: value }),
    ).toThrow();
  });
});
