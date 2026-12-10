import { describe, expect, it } from "vitest";

import {
  capReachedMessage,
  DEFAULT_RESOURCE_LIMITS,
  isAtCap,
} from "./resource-limits.js";

describe("resource limits", () => {
  it("matches the approved production caps", () => {
    expect(DEFAULT_RESOURCE_LIMITS).toEqual({
      maxProjectsPerUser: 50,
      maxEndpointsPerProject: 100,
      maxRoutesPerEndpoint: 100,
      maxApiKeysPerEndpoint: 50,
      maxCorsRulesPerEndpoint: 50,
    });
  });

  it("treats the cap as reached at the exact maximum", () => {
    expect(isAtCap(49, 50)).toBe(false);
    expect(isAtCap(50, 50)).toBe(true);
    expect(isAtCap(51, 50)).toBe(true);
  });

  it("builds stable conflict messages", () => {
    expect(capReachedMessage("project", 50, "user")).toBe(
      "Limit reached: at most 50 projects are allowed per user",
    );
    expect(capReachedMessage("endpoint", 100, "project")).toBe(
      "Limit reached: at most 100 endpoints are allowed per project",
    );
    expect(capReachedMessage("route", 100, "endpoint")).toBe(
      "Limit reached: at most 100 routes are allowed per endpoint",
    );
    expect(capReachedMessage("API key", 50, "endpoint")).toBe(
      "Limit reached: at most 50 API keys are allowed per endpoint",
    );
    expect(capReachedMessage("CORS rule", 50, "endpoint")).toBe(
      "Limit reached: at most 50 CORS rules are allowed per endpoint",
    );
  });
});
