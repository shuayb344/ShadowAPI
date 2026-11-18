import { describe, expect, it } from "vitest";

import {
  apiKeyParamsSchema,
  apiKeySingleParamsSchema,
  createApiKeySchema,
} from "./api-keys.schema.js";

describe("API Key Schema Unit Tests", () => {
  const validProjectId = "123e4567-e89b-12d3-a456-426614174000";
  const validEndpointId = "234e5678-e89b-12d3-a456-426614174000";
  const validApiKeyId = "345e6789-e89b-12d3-a456-426614174000";

  describe("apiKeyParamsSchema", () => {
    it("accepts valid UUIDs for projectId and endpointId", () => {
      const result = apiKeyParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: validEndpointId,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.projectId).toBe(validProjectId);
        expect(result.data.endpointId).toBe(validEndpointId);
      }
    });

    it("rejects non-UUID projectId", () => {
      const result = apiKeyParamsSchema.safeParse({
        projectId: "invalid-uuid",
        endpointId: validEndpointId,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Invalid project ID format");
      }
    });

    it("rejects non-UUID endpointId", () => {
      const result = apiKeyParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: "invalid-uuid",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Invalid endpoint ID format");
      }
    });

    it("rejects extraneous parameters", () => {
      const result = apiKeyParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: validEndpointId,
        extraParam: "disallowed",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("apiKeySingleParamsSchema", () => {
    it("accepts valid UUIDs for projectId, endpointId, and apiKeyId", () => {
      const result = apiKeySingleParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: validEndpointId,
        apiKeyId: validApiKeyId,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.apiKeyId).toBe(validApiKeyId);
      }
    });

    it("rejects non-UUID apiKeyId", () => {
      const result = apiKeySingleParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: validEndpointId,
        apiKeyId: "invalid-uuid",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Invalid API key ID format");
      }
    });

    it("rejects extraneous parameters", () => {
      const result = apiKeySingleParamsSchema.safeParse({
        projectId: validProjectId,
        endpointId: validEndpointId,
        apiKeyId: validApiKeyId,
        extra: "disallowed",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("createApiKeySchema", () => {
    it("accepts a valid name and trims whitespace", () => {
      const result = createApiKeySchema.safeParse({
        name: "  Production Service Key  ",
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe("Production Service Key");
        expect(result.data.expiresAt).toBeNull();
      }
    });

    it("rejects an empty name", () => {
      const result = createApiKeySchema.safeParse({
        name: "",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("API key name cannot be empty");
      }
    });

    it("rejects a whitespace-only name", () => {
      const result = createApiKeySchema.safeParse({
        name: "     ",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("API key name cannot be empty");
      }
    });

    it("rejects a name exceeding 100 characters", () => {
      const longName = "a".repeat(101);
      const result = createApiKeySchema.safeParse({
        name: longName,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("API key name cannot exceed 100 characters");
      }
    });

    it("accepts an exact 100 character name", () => {
      const hundredCharName = "a".repeat(100);
      const result = createApiKeySchema.safeParse({
        name: hundredCharName,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.name).toBe(hundredCharName);
      }
    });

    it("accepts explicit null for expiresAt", () => {
      const result = createApiKeySchema.safeParse({
        name: "Permanent Key",
        expiresAt: null,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.expiresAt).toBeNull();
      }
    });

    it("accepts valid future ISO 8601 expiration date with Z", () => {
      const futureDate = "2099-01-01T00:00:00.000Z";
      const result = createApiKeySchema.safeParse({
        name: "Expiring Key",
        expiresAt: futureDate,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.expiresAt).toBeInstanceOf(Date);
        expect(result.data.expiresAt?.toISOString()).toBe(futureDate);
      }
    });

    it("accepts valid future ISO 8601 expiration date with timezone offset", () => {
      const futureDateWithOffset = "2099-06-15T12:00:00+03:00";
      const result = createApiKeySchema.safeParse({
        name: "Offset Key",
        expiresAt: futureDateWithOffset,
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.expiresAt).toBeInstanceOf(Date);
        expect(result.data.expiresAt?.getTime()).toBe(new Date(futureDateWithOffset).getTime());
      }
    });

    it("rejects past expiration date", () => {
      const pastDate = "2020-01-01T00:00:00.000Z";
      const result = createApiKeySchema.safeParse({
        name: "Expired Key",
        expiresAt: pastDate,
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Expiration date must be in the future");
      }
    });

    it("rejects invalid date strings", () => {
      const result = createApiKeySchema.safeParse({
        name: "Bad Date Key",
        expiresAt: "not-a-valid-date",
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.message).toBe("Invalid ISO 8601 date string");
      }
    });

    it("rejects non-string expiration date", () => {
      const result = createApiKeySchema.safeParse({
        name: "Numeric Date Key",
        expiresAt: 1234567890,
      });

      expect(result.success).toBe(false);
    });

    it("rejects extraneous or server-managed properties", () => {
      const result = createApiKeySchema.safeParse({
        name: "Attempted Injected Key",
        key: "sh_live_hacked",
        keyHash: "injected",
        keyPrefix: "injected",
        id: "00000000-0000-0000-0000-000000000000",
        createdAt: "2026-01-01T00:00:00.000Z",
      });

      expect(result.success).toBe(false);
    });
  });
});
