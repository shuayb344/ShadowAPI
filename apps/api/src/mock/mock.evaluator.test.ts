import { describe, expect, it } from "vitest";

import {
  evaluateCondition,
  evaluateScenario,
  resolveRequestProperty,
  selectMatchingScenario,
  type EvaluatableScenario,
  type MockRequestData,
  type ScenarioConditionRecord,
} from "./mock.evaluator.js";

describe("Mock Condition Evaluator (Task 1)", () => {
  describe("1. resolveRequestProperty", () => {
    const baseRequest: MockRequestData = {
      headers: {
        "x-api-key": "secret-123",
        "authorization": "Bearer token456",
        "x-multi": ["val1", "val2"],
      },
      query: {
        search: "shadow",
        page: "2",
        tags: ["api", "mock"],
      },
      body: {
        user: {
          id: 101,
          name: "Alice",
          profile: {
            role: "admin",
            active: true,
            nullable: null,
          },
        },
        topNull: null,
        count: 0,
        flag: false,
      },
    };

    describe("header source", () => {
      it("normalizes header name to lowercase and returns value", () => {
        const res = resolveRequestProperty(baseRequest, "header", "X-Api-Key");
        expect(res).toEqual({ present: true, value: "secret-123" });
      });

      it("returns header array value for multi-value headers", () => {
        const res = resolveRequestProperty(baseRequest, "header", "x-multi");
        expect(res).toEqual({ present: true, value: ["val1", "val2"] });
      });

      it("returns present: false for missing header", () => {
        const res = resolveRequestProperty(baseRequest, "header", "x-nonexistent");
        expect(res).toEqual({ present: false });
      });

      it("blocks dangerous header properties", () => {
        expect(resolveRequestProperty(baseRequest, "header", "__proto__")).toEqual({
          present: false,
        });
        expect(resolveRequestProperty(baseRequest, "header", "prototype")).toEqual({
          present: false,
        });
        expect(resolveRequestProperty(baseRequest, "header", "constructor")).toEqual({
          present: false,
        });
      });
    });

    describe("query source", () => {
      it("resolves query parameter case-sensitively", () => {
        const res = resolveRequestProperty(baseRequest, "query", "search");
        expect(res).toEqual({ present: true, value: "shadow" });

        const mismatch = resolveRequestProperty(baseRequest, "query", "Search");
        expect(mismatch).toEqual({ present: false });
      });

      it("returns string array for repeated query parameters", () => {
        const res = resolveRequestProperty(baseRequest, "query", "tags");
        expect(res).toEqual({ present: true, value: ["api", "mock"] });
      });

      it("returns present: false for missing query parameter", () => {
        const res = resolveRequestProperty(baseRequest, "query", "filter");
        expect(res).toEqual({ present: false });
      });

      it("blocks dangerous query properties", () => {
        expect(resolveRequestProperty(baseRequest, "query", "__proto__")).toEqual({
          present: false,
        });
        expect(resolveRequestProperty(baseRequest, "query", "constructor")).toEqual({
          present: false,
        });
      });
    });

    describe("body source", () => {
      it("resolves top-level body property", () => {
        expect(resolveRequestProperty(baseRequest, "body", "count")).toEqual({
          present: true,
          value: 0,
        });
        expect(resolveRequestProperty(baseRequest, "body", "flag")).toEqual({
          present: true,
          value: false,
        });
      });

      it("resolves nested property with dot notation", () => {
        const res = resolveRequestProperty(baseRequest, "body", "user.profile.role");
        expect(res).toEqual({ present: true, value: "admin" });
      });

      it("distinguishes explicit null as present with value null", () => {
        const topNullRes = resolveRequestProperty(baseRequest, "body", "topNull");
        expect(topNullRes).toEqual({ present: true, value: null });

        const nestedNullRes = resolveRequestProperty(
          baseRequest,
          "body",
          "user.profile.nullable",
        );
        expect(nestedNullRes).toEqual({ present: true, value: null });
      });

      it("returns present: false for missing property", () => {
        expect(resolveRequestProperty(baseRequest, "body", "missing")).toEqual({
          present: false,
        });
        expect(resolveRequestProperty(baseRequest, "body", "user.missing")).toEqual({
          present: false,
        });
      });

      it("returns present: false when traversing through null or primitive", () => {
        // user.name is "Alice" (primitive string), cannot traverse further
        expect(resolveRequestProperty(baseRequest, "body", "user.name.first")).toEqual({
          present: false,
        });
        // topNull is null, cannot traverse further
        expect(resolveRequestProperty(baseRequest, "body", "topNull.child")).toEqual({
          present: false,
        });
      });

      it("returns present: false when body is null, undefined, or primitive", () => {
        const nullBodyReq: MockRequestData = { headers: {}, query: {}, body: null };
        expect(resolveRequestProperty(nullBodyReq, "body", "any")).toEqual({
          present: false,
        });

        const undefBodyReq: MockRequestData = { headers: {}, query: {}, body: undefined };
        expect(resolveRequestProperty(undefBodyReq, "body", "any")).toEqual({
          present: false,
        });

        const primBodyReq: MockRequestData = { headers: {}, query: {}, body: "raw string" };
        expect(resolveRequestProperty(primBodyReq, "body", "any")).toEqual({
          present: false,
        });
      });

      it("blocks dangerous property traversal anywhere in the path", () => {
        expect(resolveRequestProperty(baseRequest, "body", "__proto__")).toEqual({
          present: false,
        });
        expect(
          resolveRequestProperty(baseRequest, "body", "user.__proto__.polluted"),
        ).toEqual({ present: false });
        expect(resolveRequestProperty(baseRequest, "body", "prototype")).toEqual({
          present: false,
        });
        expect(
          resolveRequestProperty(baseRequest, "body", "user.constructor.name"),
        ).toEqual({ present: false });
      });
    });

    describe("path_param source (deferred)", () => {
      it("always resolves path_param as present: false", () => {
        expect(resolveRequestProperty(baseRequest, "path_param", "id")).toEqual({
          present: false,
        });
        expect(resolveRequestProperty(baseRequest, "path_param", "userId")).toEqual({
          present: false,
        });
      });
    });
  });

  describe("2. evaluateCondition", () => {
    const sampleReq: MockRequestData = {
      headers: {
        "x-role": "admin",
        "x-empty": "",
        "x-multi": ["alpha", "beta"],
      },
      query: {
        status: "active",
        tags: ["prod", "v2"],
      },
      body: {
        plan: "enterprise",
        tier: 3,
        enabled: true,
        nested: {
          emptyNull: null,
          data: { key: "val" },
        },
      },
    };

    describe("Correction 1: deferred path_param handling", () => {
      it("returns false for path_param equals", () => {
        const cond: ScenarioConditionRecord = {
          id: "c1",
          scenarioId: "s1",
          source: "path_param",
          property: "id",
          operator: "equals",
          value: "123",
        };
        expect(evaluateCondition(cond, sampleReq)).toBe(false);
      });

      it("returns false for path_param not_equals", () => {
        const cond: ScenarioConditionRecord = {
          id: "c2",
          scenarioId: "s1",
          source: "path_param",
          property: "id",
          operator: "not_equals",
          value: "123",
        };
        expect(evaluateCondition(cond, sampleReq)).toBe(false);
      });

      it("returns false for path_param exists", () => {
        const cond: ScenarioConditionRecord = {
          id: "c3",
          scenarioId: "s1",
          source: "path_param",
          property: "id",
          operator: "exists",
          value: null,
        };
        expect(evaluateCondition(cond, sampleReq)).toBe(false);
      });

      it("returns false for path_param not_exists (MUST return false even for not_exists)", () => {
        const cond: ScenarioConditionRecord = {
          id: "c4",
          scenarioId: "s1",
          source: "path_param",
          property: "id",
          operator: "not_exists",
          value: null,
        };
        expect(evaluateCondition(cond, sampleReq)).toBe(false);
      });
    });

    describe("exists operator", () => {
      it("returns true when header, query, or body property is present", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "header", property: "x-role", operator: "exists", value: null },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "query", property: "status", operator: "exists", value: null },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "body", property: "plan", operator: "exists", value: null },
            sampleReq,
          ),
        ).toBe(true);
      });

      it("returns true when property has an explicit JSON null (Rule 5)", () => {
        expect(
          evaluateCondition(
            {
              id: "4",
              scenarioId: "s",
              source: "body",
              property: "nested.emptyNull",
              operator: "exists",
              value: null,
            },
            sampleReq,
          ),
        ).toBe(true);
      });

      it("returns false when property is missing", () => {
        expect(
          evaluateCondition(
            { id: "5", scenarioId: "s", source: "body", property: "missing", operator: "exists", value: null },
            sampleReq,
          ),
        ).toBe(false);
      });
    });

    describe("not_exists operator", () => {
      it("returns true when property is missing", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "header", property: "x-missing", operator: "not_exists", value: null },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "missing.child", operator: "not_exists", value: null },
            sampleReq,
          ),
        ).toBe(true);
      });

      it("returns false when property is present, including explicit null (Rule 5)", () => {
        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "header", property: "x-role", operator: "not_exists", value: null },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            {
              id: "4",
              scenarioId: "s",
              source: "body",
              property: "nested.emptyNull",
              operator: "not_exists",
              value: null,
            },
            sampleReq,
          ),
        ).toBe(false);
      });
    });

    describe("Missing properties with equals and not_equals (Rule 4)", () => {
      it("returns false for equals on missing property", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "body", property: "missing", operator: "equals", value: "foo" },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "missing", operator: "equals", value: null },
            sampleReq,
          ),
        ).toBe(false);
      });

      it("returns false for not_equals on missing property", () => {
        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "body", property: "missing", operator: "not_equals", value: "foo" },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            { id: "4", scenarioId: "s", source: "header", property: "x-missing", operator: "not_equals", value: "bar" },
            sampleReq,
          ),
        ).toBe(false);
      });
    });

    describe("Primitive equality and type awareness (Rule 6)", () => {
      it("matches strict primitive equality (string, number, boolean, null)", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "body", property: "plan", operator: "equals", value: "enterprise" },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "tier", operator: "equals", value: 3 },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "body", property: "enabled", operator: "equals", value: true },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "4", scenarioId: "s", source: "body", property: "nested.emptyNull", operator: "equals", value: null },
            sampleReq,
          ),
        ).toBe(true);
      });

      it("rejects equality when types differ (type-aware)", () => {
        // tier is number 3, condition value is string "3"
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "body", property: "tier", operator: "equals", value: "3" },
            sampleReq,
          ),
        ).toBe(false);

        // enabled is boolean true, condition value is number 1 or string "true"
        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "enabled", operator: "equals", value: 1 },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "body", property: "enabled", operator: "equals", value: "true" },
            sampleReq,
          ),
        ).toBe(false);
      });

      it("handles not_equals with primitive values", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "body", property: "plan", operator: "not_equals", value: "starter" },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "plan", operator: "not_equals", value: "enterprise" },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "body", property: "nested.emptyNull", operator: "not_equals", value: "active" },
            sampleReq,
          ),
        ).toBe(true);
      });

      it("does not match equality on objects or arrays (Rule 6)", () => {
        // target is object { key: "val" }
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "body", property: "nested.data", operator: "equals", value: { key: "val" } },
            sampleReq,
          ),
        ).toBe(false);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "body", property: "nested.data", operator: "not_equals", value: { key: "val" } },
            sampleReq,
          ),
        ).toBe(false);
      });
    });

    describe("Repeated query parameter matching (Rule 11)", () => {
      // tags is ["prod", "v2"]
      it("equals matches if any repeated value matches", () => {
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "query", property: "tags", operator: "equals", value: "prod" },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "query", property: "tags", operator: "equals", value: "v2" },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "3", scenarioId: "s", source: "query", property: "tags", operator: "equals", value: "staging" },
            sampleReq,
          ),
        ).toBe(false);
      });

      it("not_equals matches if none of the repeated values match", () => {
        // "staging" is not in ["prod", "v2"], so not_equals returns true
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "query", property: "tags", operator: "not_equals", value: "staging" },
            sampleReq,
          ),
        ).toBe(true);

        // "prod" is in ["prod", "v2"], so not_equals returns false
        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "query", property: "tags", operator: "not_equals", value: "prod" },
            sampleReq,
          ),
        ).toBe(false);
      });

      it("multi-value headers behave as arrays", () => {
        // x-multi is ["alpha", "beta"]
        expect(
          evaluateCondition(
            { id: "1", scenarioId: "s", source: "header", property: "x-multi", operator: "equals", value: "beta" },
            sampleReq,
          ),
        ).toBe(true);

        expect(
          evaluateCondition(
            { id: "2", scenarioId: "s", source: "header", property: "x-multi", operator: "equals", value: "gamma" },
            sampleReq,
          ),
        ).toBe(false);
      });
    });
  });

  describe("3. evaluateScenario (strict AND logic)", () => {
    const req: MockRequestData = {
      headers: { "x-token": "abc" },
      query: { mode: "debug" },
      body: { role: "admin" },
    };

    it("returns true when all conditions match", () => {
      const scenario: EvaluatableScenario = {
        id: "s1",
        name: "all-match",
        priority: 100,
        createdAt: new Date(),
        conditions: [
          { id: "c1", scenarioId: "s1", source: "header", property: "x-token", operator: "equals", value: "abc" },
          { id: "c2", scenarioId: "s1", source: "query", property: "mode", operator: "equals", value: "debug" },
          { id: "c3", scenarioId: "s1", source: "body", property: "role", operator: "equals", value: "admin" },
        ],
      };

      expect(evaluateScenario(scenario, req)).toBe(true);
    });

    it("returns false if any condition fails (AND logic)", () => {
      const scenario: EvaluatableScenario = {
        id: "s2",
        name: "one-fails",
        priority: 100,
        createdAt: new Date(),
        conditions: [
          { id: "c1", scenarioId: "s2", source: "header", property: "x-token", operator: "equals", value: "abc" },
          { id: "c2", scenarioId: "s2", source: "query", property: "mode", operator: "equals", value: "production" }, // fails
          { id: "c3", scenarioId: "s2", source: "body", property: "role", operator: "equals", value: "admin" },
        ],
      };

      expect(evaluateScenario(scenario, req)).toBe(false);
    });

    it("returns false if conditions array is empty", () => {
      const scenario: EvaluatableScenario = {
        id: "s3",
        name: "empty-conditions",
        priority: 100,
        createdAt: new Date(),
        conditions: [],
      };

      expect(evaluateScenario(scenario, req)).toBe(false);
    });
  });

  describe("4. selectMatchingScenario (deterministic priority & tie-breaking)", () => {
    const req: MockRequestData = {
      headers: {},
      query: {},
      body: { tier: "vip" },
    };

    it("Correction 2: does not mutate the input scenarios array", () => {
      const s1: EvaluatableScenario = {
        id: "1",
        name: "low-pri",
        priority: 10,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c1", scenarioId: "1", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };
      const s2: EvaluatableScenario = {
        id: "2",
        name: "high-pri",
        priority: 500,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c2", scenarioId: "2", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };

      const originalArray = [s1, s2];
      const selected = selectMatchingScenario(originalArray, req);

      expect(selected?.id).toBe("2");
      // originalArray must not be mutated
      expect(originalArray[0].id).toBe("1");
      expect(originalArray[1].id).toBe("2");
    });

    it("selects higher priority scenario over lower priority scenario", () => {
      const sLow: EvaluatableScenario = {
        id: "low",
        name: "low",
        priority: 100,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c1", scenarioId: "low", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };
      const sHigh: EvaluatableScenario = {
        id: "high",
        name: "high",
        priority: 300,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c2", scenarioId: "high", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };

      expect(selectMatchingScenario([sLow, sHigh], req)?.id).toBe("high");
      expect(selectMatchingScenario([sHigh, sLow], req)?.id).toBe("high");
    });

    it("resolves equal priority tie using createdAt ASC (older wins)", () => {
      const sOlder: EvaluatableScenario = {
        id: "older-id",
        name: "older",
        priority: 200,
        createdAt: new Date("2026-01-01T09:00:00Z"),
        conditions: [{ id: "c1", scenarioId: "older-id", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };
      const sNewer: EvaluatableScenario = {
        id: "newer-id",
        name: "newer",
        priority: 200,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c2", scenarioId: "newer-id", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };

      expect(selectMatchingScenario([sNewer, sOlder], req)?.id).toBe("older-id");
      expect(selectMatchingScenario([sOlder, sNewer], req)?.id).toBe("older-id");
    });

    it("resolves equal priority and equal createdAt using id ASC", () => {
      const fixedDate = new Date("2026-01-01T12:00:00Z");
      const sA: EvaluatableScenario = {
        id: "00000000-0000-0000-0000-000000000001",
        name: "first-id",
        priority: 200,
        createdAt: fixedDate,
        conditions: [{ id: "c1", scenarioId: "1", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };
      const sB: EvaluatableScenario = {
        id: "00000000-0000-0000-0000-000000000002",
        name: "second-id",
        priority: 200,
        createdAt: fixedDate,
        conditions: [{ id: "c2", scenarioId: "2", source: "body", property: "tier", operator: "equals", value: "vip" }],
      };

      expect(selectMatchingScenario([sB, sA], req)?.id).toBe(sA.id);
      expect(selectMatchingScenario([sA, sB], req)?.id).toBe(sA.id);
    });

    it("skips non-matching higher priority scenario and selects matching lower priority scenario", () => {
      const sMismatchedHigh: EvaluatableScenario = {
        id: "high-mismatch",
        name: "high-mismatch",
        priority: 999,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c1", scenarioId: "high-mismatch", source: "body", property: "tier", operator: "equals", value: "basic" }], // fails
      };
      const sMatchingLow: EvaluatableScenario = {
        id: "low-match",
        name: "low-match",
        priority: 50,
        createdAt: new Date("2026-01-01T10:00:00Z"),
        conditions: [{ id: "c2", scenarioId: "low-match", source: "body", property: "tier", operator: "equals", value: "vip" }], // matches
      };

      expect(selectMatchingScenario([sMismatchedHigh, sMatchingLow], req)?.id).toBe("low-match");
    });

    it("returns null when no candidate scenario matches (triggering default fallback)", () => {
      const sMismatch: EvaluatableScenario = {
        id: "mismatch",
        name: "mismatch",
        priority: 100,
        createdAt: new Date(),
        conditions: [{ id: "c1", scenarioId: "mismatch", source: "body", property: "tier", operator: "equals", value: "other" }],
      };

      expect(selectMatchingScenario([sMismatch], req)).toBeNull();
      expect(selectMatchingScenario([], req)).toBeNull();
    });
  });
});
