import crypto from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  API_KEY_ENTROPY_BYTES,
  API_KEY_PREFIX,
  createKeyPrefix,
  extractMockApiKeyCredentials,
  generateRawApiKey,
  hashApiKey,
  isApiKeyExpired,
} from "./api-keys.utils.js";

describe("API Key Utilities Unit Tests", () => {
  describe("generateRawApiKey", () => {
    it("generates a key with the standard 'sh_live_' prefix", () => {
      const key = generateRawApiKey();
      expect(key.startsWith(API_KEY_PREFIX)).toBe(true);
    });

    it("generates a key of exactly 51 characters (8 prefix + 43 base64url characters)", () => {
      const key = generateRawApiKey();
      expect(key).toHaveLength(51);
      const secretPart = key.slice(API_KEY_PREFIX.length);
      expect(secretPart).toHaveLength(43);
      // Base64url character set: A-Z, a-z, 0-9, -, _
      expect(secretPart).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it("generates distinct keys across multiple invocations", () => {
      const count = 100;
      const keys = new Set<string>();
      for (let i = 0; i < count; i++) {
        keys.add(generateRawApiKey());
      }
      expect(keys.size).toBe(count);
    });
  });

  describe("hashApiKey", () => {
    it("computes a deterministic 64-character lowercase hex SHA-256 digest", () => {
      const key = "sh_live_test_api_key_sample_value_12345";
      const hash1 = hashApiKey(key);
      const hash2 = hashApiKey(key);

      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64);
      expect(hash1).toMatch(/^[0-9a-f]{64}$/);
    });

    it("matches standard SHA-256 test vectors", () => {
      // Empty string SHA-256
      expect(hashApiKey("")).toBe(
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      );

      // Known test value
      const expected = crypto.createHash("sha256").update("hello-shadowapi", "utf8").digest("hex");
      expect(hashApiKey("hello-shadowapi")).toBe(expected);
    });

    it("produces different hashes for distinct inputs", () => {
      const hashA = hashApiKey("sh_live_key_a");
      const hashB = hashApiKey("sh_live_key_b");
      expect(hashA).not.toBe(hashB);
    });
  });

  describe("createKeyPrefix", () => {
    it("slices the first 16 characters and appends '...'", () => {
      const key = "sh_live_12345678abcdefghijklmnopqrstuvwxyz01234567";
      const prefix = createKeyPrefix(key);
      expect(prefix).toBe("sh_live_12345678...");
      expect(prefix).toHaveLength(19);
    });

    it("handles standard 51-character generated keys", () => {
      const key = generateRawApiKey();
      const prefix = createKeyPrefix(key);
      expect(prefix).toHaveLength(19);
      expect(prefix.startsWith("sh_live_")).toBe(true);
      expect(prefix.endsWith("...")).toBe(true);
      expect(prefix.slice(0, 16)).toBe(key.slice(0, 16));
    });
  });

  describe("isApiKeyExpired", () => {
    const fixedNow = new Date("2026-11-18T12:00:00.000Z");

    it("returns false when expiresAt is null or undefined", () => {
      expect(isApiKeyExpired(null, fixedNow)).toBe(false);
      expect(isApiKeyExpired(undefined, fixedNow)).toBe(false);
    });

    it("returns false for invalid date strings", () => {
      expect(isApiKeyExpired("not-a-date", fixedNow)).toBe(false);
      expect(isApiKeyExpired("", fixedNow)).toBe(false);
    });

    it("returns true when expiration timestamp is strictly in the past", () => {
      const pastDate = new Date("2026-11-18T11:59:59.999Z");
      expect(isApiKeyExpired(pastDate, fixedNow)).toBe(true);
      expect(isApiKeyExpired("2026-11-18T11:59:59.999Z", fixedNow)).toBe(true);
    });

    it("returns true when expiration timestamp exactly equals current time", () => {
      expect(isApiKeyExpired(fixedNow, fixedNow)).toBe(true);
      expect(isApiKeyExpired("2026-11-18T12:00:00.000Z", fixedNow)).toBe(true);
    });

    it("returns false when expiration timestamp is in the future", () => {
      const futureDate = new Date("2026-11-18T12:00:00.001Z");
      expect(isApiKeyExpired(futureDate, fixedNow)).toBe(false);
      expect(isApiKeyExpired("2026-11-18T12:00:00.001Z", fixedNow)).toBe(false);
      expect(isApiKeyExpired("2099-01-01T00:00:00.000Z", fixedNow)).toBe(false);
    });
  });

  describe("extractMockApiKeyCredentials", () => {
    const rawKeyA = "sh_live_1111111111111111111111111111111111111111111";
    const rawKeyB = "sh_live_2222222222222222222222222222222222222222222";

    it("returns 'none' when rawHeaders is empty or contains no auth headers", () => {
      expect(extractMockApiKeyCredentials([])).toEqual({ kind: "none" });
      expect(
        extractMockApiKeyCredentials([
          "Host",
          "localhost:3000",
          "User-Agent",
          "curl/7.68.0",
          "Accept",
          "*/*",
        ]),
      ).toEqual({ kind: "none" });
    });

    it("treats whitespace-only header values as absent ('none')", () => {
      expect(extractMockApiKeyCredentials(["x-api-key", "   "])).toEqual({
        kind: "none",
      });
      expect(extractMockApiKeyCredentials(["Authorization", "   "])).toEqual({
        kind: "none",
      });
      expect(
        extractMockApiKeyCredentials([
          "x-api-key",
          "   ",
          "Authorization",
          " \t \n ",
        ]),
      ).toEqual({ kind: "none" });
    });

    it("extracts valid key from x-api-key (case-insensitive and trimmed)", () => {
      expect(
        extractMockApiKeyCredentials(["x-api-key", `  ${rawKeyA}  `]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "x-api-key",
      });

      expect(
        extractMockApiKeyCredentials(["X-API-KEY", rawKeyA]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "x-api-key",
      });

      expect(
        extractMockApiKeyCredentials(["X-Api-Key", rawKeyA]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "x-api-key",
      });
    });

    it("extracts valid key from Authorization: Bearer (case-insensitive and trimmed)", () => {
      expect(
        extractMockApiKeyCredentials(["Authorization", `Bearer ${rawKeyA}`]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "authorization",
      });

      expect(
        extractMockApiKeyCredentials(["authorization", `bearer ${rawKeyA}`]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "authorization",
      });

      expect(
        extractMockApiKeyCredentials(["AUTHORIZATION", `BEARER   ${rawKeyA}   `]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "authorization",
      });
    });

    it("extracts valid key with source 'both_matching' when both headers supply identical keys", () => {
      expect(
        extractMockApiKeyCredentials([
          "x-api-key",
          rawKeyA,
          "Authorization",
          `Bearer ${rawKeyA}`,
        ]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "both_matching",
      });
    });

    it("detects conflicting credentials when both headers provide differing keys", () => {
      const result = extractMockApiKeyCredentials([
        "x-api-key",
        rawKeyA,
        "Authorization",
        `Bearer ${rawKeyB}`,
      ]);

      expect(result).toEqual({ kind: "conflicting_headers" });
      // Invariant: Error variant must never carry raw credentials
      expect(JSON.stringify(result)).not.toContain(rawKeyA);
      expect(JSON.stringify(result)).not.toContain(rawKeyB);
    });

    it("accepts identical duplicate occurrences of x-api-key", () => {
      expect(
        extractMockApiKeyCredentials([
          "x-api-key",
          rawKeyA,
          "X-Api-Key",
          `  ${rawKeyA}  `,
        ]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "x-api-key",
      });
    });

    it("accepts identical duplicate occurrences of Authorization", () => {
      expect(
        extractMockApiKeyCredentials([
          "Authorization",
          `Bearer ${rawKeyA}`,
          "authorization",
          `bearer ${rawKeyA}`,
        ]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "authorization",
      });
    });

    it("detects conflicting duplicate occurrences of x-api-key", () => {
      const result = extractMockApiKeyCredentials([
        "x-api-key",
        rawKeyA,
        "x-api-key",
        rawKeyB,
      ]);

      expect(result).toEqual({
        kind: "conflicting_duplicates",
        header: "x-api-key",
      });
      expect(JSON.stringify(result)).not.toContain(rawKeyA);
      expect(JSON.stringify(result)).not.toContain(rawKeyB);
    });

    it("detects conflicting duplicate occurrences of Authorization", () => {
      const result = extractMockApiKeyCredentials([
        "Authorization",
        `Bearer ${rawKeyA}`,
        "Authorization",
        `Bearer ${rawKeyB}`,
      ]);

      expect(result).toEqual({
        kind: "conflicting_duplicates",
        header: "authorization",
      });
      expect(JSON.stringify(result)).not.toContain(rawKeyA);
      expect(JSON.stringify(result)).not.toContain(rawKeyB);
    });

    it("classifies malformed Authorization with invalid scheme", () => {
      // Without x-api-key
      const resWithout = extractMockApiKeyCredentials([
        "Authorization",
        "Basic dXNlcjpwYXNz",
      ]);
      expect(resWithout).toEqual({
        kind: "malformed_authorization",
        reason: "invalid_scheme",
        hasXApiKey: false,
      });

      // With x-api-key
      const resWith = extractMockApiKeyCredentials([
        "x-api-key",
        rawKeyA,
        "Authorization",
        "Basic dXNlcjpwYXNz",
      ]);
      expect(resWith).toEqual({
        kind: "malformed_authorization",
        reason: "invalid_scheme",
        hasXApiKey: true,
      });
      expect(JSON.stringify(resWith)).not.toContain(rawKeyA);

      // Other invalid schemes
      expect(
        extractMockApiKeyCredentials(["Authorization", "Token abc-123"]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "invalid_scheme",
        hasXApiKey: false,
      });

      // Scheme without space delimiter (e.g. BearerToken)
      expect(
        extractMockApiKeyCredentials(["Authorization", `Bearer${rawKeyA}`]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "invalid_scheme",
        hasXApiKey: false,
      });
    });

    it("classifies malformed Authorization with missing token", () => {
      // Exactly "Bearer" without token
      expect(
        extractMockApiKeyCredentials(["Authorization", "Bearer"]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "missing_token",
        hasXApiKey: false,
      });

      // "Bearer   " with trailing whitespace
      expect(
        extractMockApiKeyCredentials(["Authorization", "Bearer    "]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "missing_token",
        hasXApiKey: false,
      });

      // With x-api-key present
      const resWith = extractMockApiKeyCredentials([
        "x-api-key",
        rawKeyA,
        "Authorization",
        "Bearer",
      ]);
      expect(resWith).toEqual({
        kind: "malformed_authorization",
        reason: "missing_token",
        hasXApiKey: true,
      });
      expect(JSON.stringify(resWith)).not.toContain(rawKeyA);
    });

    it("classifies malformed Authorization with multiple tokens", () => {
      // Space separated multiple tokens
      expect(
        extractMockApiKeyCredentials(["Authorization", `Bearer ${rawKeyA} extra-token`]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "multiple_tokens",
        hasXApiKey: false,
      });

      // Tab separated multiple tokens
      expect(
        extractMockApiKeyCredentials(["Authorization", `Bearer token1\ttoken2`]),
      ).toEqual({
        kind: "malformed_authorization",
        reason: "multiple_tokens",
        hasXApiKey: false,
      });

      // With x-api-key present
      const resWith = extractMockApiKeyCredentials([
        "x-api-key",
        rawKeyA,
        "Authorization",
        "Bearer token1 token2",
      ]);
      expect(resWith).toEqual({
        kind: "malformed_authorization",
        reason: "multiple_tokens",
        hasXApiKey: true,
      });
      expect(JSON.stringify(resWith)).not.toContain(rawKeyA);
    });

    it("safely handles odd-length rawHeaders arrays or undefined values", () => {
      expect(extractMockApiKeyCredentials(["x-api-key"])).toEqual({
        kind: "none",
      });
      expect(
        extractMockApiKeyCredentials(["x-api-key", rawKeyA, "trailing-header"]),
      ).toEqual({
        kind: "valid",
        key: rawKeyA,
        source: "x-api-key",
      });
    });
  });
});
