import { describe, expect, it } from "vitest";

import {
  corsParamsSchema,
  corsSingleParamsSchema,
  createCorsRuleSchema,
} from "./cors.schema.js";

describe("CORS Zod Schemas Unit Tests", () => {
  describe("corsParamsSchema", () => {
    it("accepts valid UUIDs for projectId and endpointId", () => {
      const result = corsParamsSchema.safeParse({
        projectId: "123e4567-e89b-12d3-a456-426614174000",
        endpointId: "234e5678-e89b-12d3-a456-426614174000",
      });
      expect(result.success).toBe(true);
    });

    it("rejects non-UUID projectId or endpointId", () => {
      const res1 = corsParamsSchema.safeParse({
        projectId: "not-a-uuid",
        endpointId: "234e5678-e89b-12d3-a456-426614174000",
      });
      expect(res1.success).toBe(false);

      const res2 = corsParamsSchema.safeParse({
        projectId: "123e4567-e89b-12d3-a456-426614174000",
        endpointId: "not-a-uuid",
      });
      expect(res2.success).toBe(false);
    });

    it("rejects unexpected properties", () => {
      const result = corsParamsSchema.safeParse({
        projectId: "123e4567-e89b-12d3-a456-426614174000",
        endpointId: "234e5678-e89b-12d3-a456-426614174000",
        extra: "field",
      });
      expect(result.success).toBe(false);
    });
  });

  describe("corsSingleParamsSchema", () => {
    it("accepts valid UUIDs for projectId, endpointId, and corsId", () => {
      const result = corsSingleParamsSchema.safeParse({
        projectId: "123e4567-e89b-12d3-a456-426614174000",
        endpointId: "234e5678-e89b-12d3-a456-426614174000",
        corsId: "345e6789-e89b-12d3-a456-426614174000",
      });
      expect(result.success).toBe(true);
    });

    it("rejects invalid corsId format", () => {
      const result = corsSingleParamsSchema.safeParse({
        projectId: "123e4567-e89b-12d3-a456-426614174000",
        endpointId: "234e5678-e89b-12d3-a456-426614174000",
        corsId: "not-a-uuid",
      });
      expect(result.success).toBe(false);
    });
  });

  describe("createCorsRuleSchema", () => {
    it("accepts valid origin and defaults allowCredentials to false", () => {
      const result = createCorsRuleSchema.safeParse({
        origin: "http://localhost:3000",
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.origin).toBe("http://localhost:3000");
        expect(result.data.allowCredentials).toBe(false);
      }
    });

    it("accepts valid origin with explicit allowCredentials: true", () => {
      const result = createCorsRuleSchema.safeParse({
        origin: "https://app.example.com",
        allowCredentials: true,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.origin).toBe("https://app.example.com");
        expect(result.data.allowCredentials).toBe(true);
      }
    });

    it("canonicalizes origin during parse", () => {
      const result = createCorsRuleSchema.safeParse({
        origin: "http://LOCALHOST:80",
        allowCredentials: false,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.origin).toBe("http://localhost");
      }
    });

    it("accepts wildcard '*' when allowCredentials is false", () => {
      const res1 = createCorsRuleSchema.safeParse({ origin: "*" });
      expect(res1.success).toBe(true);
      if (res1.success) {
        expect(res1.data.origin).toBe("*");
        expect(res1.data.allowCredentials).toBe(false);
      }

      const res2 = createCorsRuleSchema.safeParse({ origin: "*", allowCredentials: false });
      expect(res2.success).toBe(true);
    });

    it("rejects wildcard '*' when allowCredentials is true", () => {
      const result = createCorsRuleSchema.safeParse({
        origin: "*",
        allowCredentials: true,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe(
          "Credentials cannot be enabled when origin is '*'",
        );
      }
    });

    it("rejects invalid origin formats (trailing slashes, paths, userinfo)", () => {
      const res1 = createCorsRuleSchema.safeParse({ origin: "https://example.com/" });
      expect(res1.success).toBe(false);

      const res2 = createCorsRuleSchema.safeParse({ origin: "https://example.com/api" });
      expect(res2.success).toBe(false);

      const res3 = createCorsRuleSchema.safeParse({ origin: "https://@example.com" });
      expect(res3.success).toBe(false);
    });

    it("rejects unexpected properties (strictObject)", () => {
      const result = createCorsRuleSchema.safeParse({
        origin: "http://localhost:3000",
        extra: "malicious",
      });
      expect(result.success).toBe(false);
    });
  });
});
