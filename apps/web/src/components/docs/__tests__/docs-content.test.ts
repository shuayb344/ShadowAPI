import { describe, expect, it } from "vitest";

import {
  DOCS_EXAMPLES,
  DOCS_GROUPS,
  DOCS_LIMITS,
  DOCS_SECTIONS,
} from "../docs-content";

describe("docs-content metadata", () => {
  it("defines all five navigation groups", () => {
    expect(DOCS_GROUPS).toHaveLength(5);
    expect(DOCS_GROUPS.map((g) => g.id)).toEqual([
      "getting-started",
      "endpoints-routing",
      "scenarios-failures",
      "security-observability",
      "reference",
    ]);
  });

  it("defines all 14 unique documentation sections mapped to valid groups", () => {
    expect(DOCS_SECTIONS).toHaveLength(14);

    const ids = DOCS_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(14);

    const groupIds = new Set(DOCS_GROUPS.map((group) => group.id));
    for (const section of DOCS_SECTIONS) {
      expect(groupIds.has(section.groupId)).toBe(true);
      expect(section.title.trim().length).toBeGreaterThan(0);
      expect(section.description.trim().length).toBeGreaterThan(0);
    }

    expect(ids).toEqual([
      "introduction",
      "core-concepts",
      "creating-endpoints",
      "public-endpoint-ids",
      "route-path-normalization",
      "conditional-scenarios",
      "configured-delays",
      "failure-simulation",
      "api-key-authentication",
      "cors-configuration",
      "request-history",
      "monthly-quotas",
      "request-tester",
      "limitations",
    ]);
  });

  it("matches verified backend/frontend platform limits and defaults", () => {
    expect(DOCS_LIMITS.endpointNameMinLength).toBe(3);
    expect(DOCS_LIMITS.endpointNameMaxLength).toBe(50);
    expect(DOCS_LIMITS.maxScenariosPerRoute).toBe(20);
    expect(DOCS_LIMITS.maxConditionsPerScenario).toBe(20);
    expect(DOCS_LIMITS.maxDelayMs).toBe(30_000);
    expect(DOCS_LIMITS.defaultSimulatedTimeoutMs).toBe(5_000);
    expect(DOCS_LIMITS.historyRetentionDays).toBe(7);
    expect(DOCS_LIMITS.defaultMonthlyQuota).toBe(10_000);
    expect(DOCS_LIMITS.defaultMockRateLimitPerMinutePerIp).toBe(240);
    expect(DOCS_LIMITS.defaultManagementRateLimitPerMinutePerUser).toBe(600);
  });

  it("uses placeholder API host rather than an unverified production hostname in examples", () => {
    expect(DOCS_EXAMPLES.publicMockCall).toContain("https://<your-api-host>/mock/ep_");
    expect(DOCS_EXAMPLES.apiKeyHeaders).toContain("x-api-key: sh_live_");
    expect(DOCS_EXAMPLES.apiKeyHeaders).toContain("Authorization: Bearer sh_live_");
  });
});
