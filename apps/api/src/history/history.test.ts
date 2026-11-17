import { describe, expect, it } from "vitest";

import { sanitizeHistoryPath } from "./history.service.js";

describe("History Service Unit Tests", () => {
  describe("sanitizeHistoryPath", () => {
    it("preserves standard normalized paths", () => {
      expect(sanitizeHistoryPath("/users")).toBe("/users");
      expect(sanitizeHistoryPath("/api/v1/projects/123")).toBe("/api/v1/projects/123");
      expect(sanitizeHistoryPath("/")).toBe("/");
    });

    it("strips query string containing secrets or API keys", () => {
      expect(sanitizeHistoryPath("/users?api_key=secret_123&token=abc")).toBe("/users");
      expect(sanitizeHistoryPath("/?query=test")).toBe("/");
      expect(sanitizeHistoryPath("/endpoint?")).toBe("/endpoint");
    });

    it("strips hash fragment identifiers", () => {
      expect(sanitizeHistoryPath("/docs#section-1")).toBe("/docs");
      expect(sanitizeHistoryPath("/#top")).toBe("/");
    });

    it("strips both query strings and hash fragments", () => {
      expect(sanitizeHistoryPath("/data?secret=xyz#results")).toBe("/data");
    });

    it("ensures path always begins with leading slash", () => {
      expect(sanitizeHistoryPath("users")).toBe("/users");
      expect(sanitizeHistoryPath("items/details?filter=all")).toBe("/items/details");
    });

    it("trims surrounding whitespace", () => {
      expect(sanitizeHistoryPath("  /padded/path?query=val  ")).toBe("/padded/path");
    });
  });
});
