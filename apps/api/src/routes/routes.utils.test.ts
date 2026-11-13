import { describe, expect, it } from "vitest";

import { normalizeRoutePath, RoutePathError } from "./routes.utils.js";

describe("Route Path Normalization Utility (ADR-019)", () => {
  describe("1. Ordinary paths", () => {
    it("preserves standard single-segment path", () => {
      expect(normalizeRoutePath("/users")).toBe("/users");
    });

    it("preserves standard multi-segment path", () => {
      expect(normalizeRoutePath("/api/v1/items/123")).toBe("/api/v1/items/123");
    });

    it("handles hyphens, underscores, dots, and numbers", () => {
      expect(normalizeRoutePath("/v2/user_accounts/123-abc.json")).toBe(
        "/v2/user_accounts/123-abc.json",
      );
    });
  });

  describe("2. Root path", () => {
    it("preserves single slash root path", () => {
      expect(normalizeRoutePath("/")).toBe("/");
    });

    it("normalizes repeated slashes representing root path to '/'", () => {
      expect(normalizeRoutePath("///")).toBe("/");
      expect(normalizeRoutePath("////")).toBe("/");
    });
  });

  describe("3. Trailing slash removal", () => {
    it("removes trailing slash from single-segment path", () => {
      expect(normalizeRoutePath("/users/")).toBe("/users");
    });

    it("removes trailing slash from multi-segment path", () => {
      expect(normalizeRoutePath("/a/b/c/")).toBe("/a/b/c");
    });

    it("removes multiple trailing slashes", () => {
      expect(normalizeRoutePath("/users///")).toBe("/users");
    });

    it("does not remove the root slash", () => {
      expect(normalizeRoutePath("/")).toBe("/");
    });
  });

  describe("4. Repeated internal slash collapsing", () => {
    it("collapses repeated internal slashes", () => {
      expect(normalizeRoutePath("//users///profile")).toBe("/users/profile");
    });

    it("collapses repeated internal and boundary slashes together", () => {
      expect(normalizeRoutePath("///a////b/////c///")).toBe("/a/b/c");
    });
  });

  describe("5. Case preservation", () => {
    it("preserves mixed case in route paths", () => {
      expect(normalizeRoutePath("/Users/Profile")).toBe("/Users/Profile");
    });

    it("preserves all-uppercase path segments", () => {
      expect(normalizeRoutePath("/API/V1/USERS")).toBe("/API/V1/USERS");
    });

    it("preserves distinct case across sibling routes", () => {
      expect(normalizeRoutePath("/users")).not.toBe(
        normalizeRoutePath("/Users"),
      );
    });
  });

  describe("6. Malformed percent-encoding rejection", () => {
    it("rejects incomplete percent-encoding with single hex digit", () => {
      expect(() => normalizeRoutePath("/users/%2")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/%2")).toThrow(
        /Malformed percent-encoding/i,
      );
    });

    it("rejects percent-encoding with non-hex characters", () => {
      expect(() => normalizeRoutePath("/items/%ZZ")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/items/%G1")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/items/%1G")).toThrow(RoutePathError);
    });

    it("rejects dangling percent at end of path", () => {
      expect(() => normalizeRoutePath("/foo/%")).toThrow(RoutePathError);
    });

    it("rejects standalone percent in middle segment", () => {
      expect(() => normalizeRoutePath("/foo/%/bar")).toThrow(RoutePathError);
    });

    it("rejects invalid UTF-8 byte sequences", () => {
      expect(() => normalizeRoutePath("/items/%E0%A0")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/items/%FF")).toThrow(RoutePathError);
    });

    it("rejects malformed percent-encoding in path even when followed by valid query string", () => {
      expect(() => normalizeRoutePath("/users/%ZZ?filter=admin")).toThrow(
        RoutePathError,
      );
    });
  });

  describe("7. Encoded slashes and route boundaries", () => {
    it("ensures %2F does not introduce a new path segment", () => {
      const normalized = normalizeRoutePath("/users/%2F123");
      expect(normalized).toBe("/users/%2F123");

      // Verify segment count remains 2 (users and %2F123)
      const segments = normalized.split("/").filter(Boolean);
      expect(segments).toEqual(["users", "%2F123"]);
    });

    it("normalizes lowercase %2f to uppercase %2F while preserving segment identity", () => {
      const normalized = normalizeRoutePath("/users/%2f123");
      expect(normalized).toBe("/users/%2F123");
    });

    it("preserves multiple encoded slashes within a segment without splitting", () => {
      const normalized = normalizeRoutePath("/nested/%2Fa%2Fb%2Fc");
      expect(normalized).toBe("/nested/%2Fa%2Fb%2Fc");
      const segments = normalized.split("/").filter(Boolean);
      expect(segments).toEqual(["nested", "%2Fa%2Fb%2Fc"]);
    });

    it("does not strip %2F as a trailing slash", () => {
      const normalized = normalizeRoutePath("/users/%2F");
      expect(normalized).toBe("/users/%2F");
      const segments = normalized.split("/").filter(Boolean);
      expect(segments).toEqual(["users", "%2F"]);
    });

    it("preserves valid multi-byte UTF-8 percent-encoded segments with uppercase hex digits", () => {
      expect(normalizeRoutePath("/users/%C3%A9")).toBe("/users/%C3%A9");
      expect(normalizeRoutePath("/users/%c3%a9")).toBe("/users/%C3%A9");
    });
  });

  describe("8. Control character rejection", () => {
    it("rejects encoded null byte (%00)", () => {
      expect(() => normalizeRoutePath("/users/%00")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/%00")).toThrow(
        /control characters/i,
      );
    });

    it("rejects encoded line feed (%0A / %0a)", () => {
      expect(() => normalizeRoutePath("/users/%0A")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/%0a")).toThrow(RoutePathError);
    });

    it("rejects encoded carriage return (%0D / %0d)", () => {
      expect(() => normalizeRoutePath("/users/%0D")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/%0d")).toThrow(RoutePathError);
    });

    it("rejects encoded ASCII unit separator (%1F)", () => {
      expect(() => normalizeRoutePath("/users/%1F")).toThrow(RoutePathError);
    });

    it("rejects encoded delete character (%7F)", () => {
      expect(() => normalizeRoutePath("/users/%7F")).toThrow(RoutePathError);
    });

    it("rejects encoded tab (%09)", () => {
      expect(() => normalizeRoutePath("/users/%09")).toThrow(RoutePathError);
    });

    it("rejects literal control characters in raw string", () => {
      expect(() => normalizeRoutePath("/users/\x00")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/\n")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/\r")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/\t")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/\x1f")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("/users/\x7f")).toThrow(RoutePathError);
    });
  });

  describe("9. Query string handling", () => {
    it("strips query string from path", () => {
      expect(normalizeRoutePath("/users?filter=admin")).toBe("/users");
    });

    it("strips query string and removes trailing slash from path", () => {
      expect(normalizeRoutePath("/users/?filter=admin")).toBe("/users");
    });

    it("strips complex query string with multiple parameters", () => {
      expect(
        normalizeRoutePath("/api/items?category=books&sort=desc&limit=10"),
      ).toBe("/api/items");
    });

    it("strips empty query string", () => {
      expect(normalizeRoutePath("/users?")).toBe("/users");
    });

    it("handles query string on root path", () => {
      expect(normalizeRoutePath("/?filter=admin")).toBe("/");
      expect(normalizeRoutePath("/?")).toBe("/");
    });

    it("does not affect path normalization when query string contains malformed percent-encoding", () => {
      expect(normalizeRoutePath("/users?filter=%ZZ")).toBe("/users");
    });
  });

  describe("10. Empty and invalid inputs rejection", () => {
    it("rejects empty string", () => {
      expect(() => normalizeRoutePath("")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("")).toThrow(/must begin with '\/'/i);
    });

    it("rejects path missing leading slash", () => {
      expect(() => normalizeRoutePath("users")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("users/profile")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath("users")).toThrow(/must begin with '\/'/i);
    });

    it("rejects null input", () => {
      expect(() => normalizeRoutePath(null)).toThrow(RoutePathError);
      expect(() => normalizeRoutePath(null)).toThrow(/must be a string/i);
    });

    it("rejects undefined input", () => {
      expect(() => normalizeRoutePath(undefined)).toThrow(RoutePathError);
      expect(() => normalizeRoutePath(undefined)).toThrow(/must be a string/i);
    });

    it("rejects non-string types", () => {
      expect(() => normalizeRoutePath(12345)).toThrow(RoutePathError);
      expect(() => normalizeRoutePath(true)).toThrow(RoutePathError);
      expect(() => normalizeRoutePath({})).toThrow(RoutePathError);
      expect(() => normalizeRoutePath([])).toThrow(RoutePathError);
    });

    it("rejects whitespace-only string or leading whitespace", () => {
      expect(() => normalizeRoutePath("   ")).toThrow(RoutePathError);
      expect(() => normalizeRoutePath(" /users")).toThrow(RoutePathError);
    });

    it("rejects query-only string that lacks a leading slash path", () => {
      expect(() => normalizeRoutePath("?filter=admin")).toThrow(RoutePathError);
    });
  });
});
