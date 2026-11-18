import { describe, expect, it } from "vitest";

import { canonicalizeOrigin, tryCanonicalizeOrigin } from "./cors.utils.js";

describe("CORS Origin Canonicalization & Validation Unit Tests", () => {
  describe("Valid Origins & Canonicalization", () => {
    it("accepts and preserves literal wildcard '*'", () => {
      expect(canonicalizeOrigin("*")).toBe("*");
      expect(canonicalizeOrigin("  *  ")).toBe("*");
    });

    it("canonicalizes standard http and https origins", () => {
      expect(canonicalizeOrigin("http://localhost")).toBe("http://localhost");
      expect(canonicalizeOrigin("https://example.com")).toBe("https://example.com");
    });

    it("normalizes scheme and hostname casing to lowercase", () => {
      expect(canonicalizeOrigin("HTTP://EXAMPLE.COM")).toBe("http://example.com");
      expect(canonicalizeOrigin("HTTPS://Sub.Domain.ORG")).toBe("https://sub.domain.org");
      expect(canonicalizeOrigin("http://LOCALHOST:3000")).toBe("http://localhost:3000");
    });

    it("strips default port 80 for HTTP", () => {
      expect(canonicalizeOrigin("http://example.com:80")).toBe("http://example.com");
      expect(canonicalizeOrigin("http://localhost:80")).toBe("http://localhost");
    });

    it("strips default port 443 for HTTPS", () => {
      expect(canonicalizeOrigin("https://example.com:443")).toBe("https://example.com");
      expect(canonicalizeOrigin("https://sub.example.com:443")).toBe("https://sub.example.com");
    });

    it("preserves non-default ports", () => {
      expect(canonicalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
      expect(canonicalizeOrigin("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080");
      expect(canonicalizeOrigin("https://example.com:8443")).toBe("https://example.com:8443");
      expect(canonicalizeOrigin("http://example.com:443")).toBe("http://example.com:443"); // 443 on HTTP is non-default!
      expect(canonicalizeOrigin("https://example.com:80")).toBe("https://example.com:80"); // 80 on HTTPS is non-default!
    });

    it("supports IPv4 origins", () => {
      expect(canonicalizeOrigin("http://127.0.0.1")).toBe("http://127.0.0.1");
      expect(canonicalizeOrigin("http://192.168.1.100:5000")).toBe("http://192.168.1.100:5000");
    });

    it("supports IPv6 bracketed origins", () => {
      expect(canonicalizeOrigin("http://[::1]")).toBe("http://[::1]");
      expect(canonicalizeOrigin("http://[::1]:3000")).toBe("http://[::1]:3000");
      expect(canonicalizeOrigin("http://[0:0:0:0:0:0:0:1]:3000")).toBe("http://[::1]:3000");
    });
  });

  describe("Rejected Origins", () => {
    it("rejects non-string inputs", () => {
      // @ts-expect-error testing invalid input types
      expect(() => canonicalizeOrigin(123)).toThrow("Origin must be a string");
      // @ts-expect-error testing invalid input types
      expect(() => canonicalizeOrigin(null)).toThrow("Origin must be a string");
    });

    it("rejects empty or whitespace-only inputs", () => {
      expect(() => canonicalizeOrigin("")).toThrow("Origin cannot be empty");
      expect(() => canonicalizeOrigin("   ")).toThrow("Origin cannot be empty");
    });

    it("rejects control characters (CR, LF, tabs, null bytes)", () => {
      expect(() => canonicalizeOrigin("http://example.com\r")).toThrow("Origin contains invalid control characters");
      expect(() => canonicalizeOrigin("http://example.com\n")).toThrow("Origin contains invalid control characters");
      expect(() => canonicalizeOrigin("http://example.com\t")).toThrow("Origin contains invalid control characters");
      expect(() => canonicalizeOrigin("http://example.com\x00")).toThrow("Origin contains invalid control characters");
    });

    it("rejects backslashes to prevent URL parser reinterpretation", () => {
      expect(() => canonicalizeOrigin("https:\\example.com")).toThrow("Origin must not contain backslashes");
      expect(() => canonicalizeOrigin("https://example.com\\path")).toThrow("Origin must not contain backslashes");
    });

    it("rejects userinfo, including empty userinfo with '@'", () => {
      expect(() => canonicalizeOrigin("https://@example.com")).toThrow("Origin must not contain userinfo");
      expect(() => canonicalizeOrigin("https://user:pass@example.com")).toThrow("Origin must not contain userinfo");
      expect(() => canonicalizeOrigin("http://:@localhost:3000")).toThrow("Origin must not contain userinfo");
    });

    it("rejects trailing slashes", () => {
      expect(() => canonicalizeOrigin("https://example.com/")).toThrow("Origin must not contain a trailing slash or path");
      expect(() => canonicalizeOrigin("http://localhost:3000/")).toThrow("Origin must not contain a trailing slash or path");
    });

    it("rejects paths beyond the origin", () => {
      expect(() => canonicalizeOrigin("https://example.com/api")).toThrow("Origin must not contain a path");
      expect(() => canonicalizeOrigin("http://localhost:3000/v1/mock")).toThrow("Origin must not contain a path");
    });

    it("rejects query strings and fragments", () => {
      expect(() => canonicalizeOrigin("https://example.com?query=1")).toThrow("Origin must not contain query strings or fragments");
      expect(() => canonicalizeOrigin("https://example.com#section")).toThrow("Origin must not contain query strings or fragments");
      expect(() => canonicalizeOrigin("http://localhost:3000/?foo=bar")).toThrow("Origin must not contain query strings or fragments");
    });

    it("rejects unsupported schemes", () => {
      expect(() => canonicalizeOrigin("ftp://example.com")).toThrow("Origin scheme must be http or https");
      expect(() => canonicalizeOrigin("file:///C:/test")).toThrow("Origin scheme must be http or https");
      expect(() => canonicalizeOrigin("javascript:alert(1)")).toThrow("Origin scheme must be http or https");
      expect(() => canonicalizeOrigin("ws://localhost:3000")).toThrow("Origin scheme must be http or https");
    });

    it("rejects invalid ports", () => {
      expect(() => canonicalizeOrigin("http://example.com:0")).toThrow("Origin port cannot be 0");
      expect(() => canonicalizeOrigin("http://example.com:65536")).toThrow("Origin must be a valid URL or '*'");
      expect(() => canonicalizeOrigin("http://example.com:abc")).toThrow("Origin must be a valid URL or '*'");
    });

    it("rejects arbitrary text that is not a valid URL or '*'", () => {
      expect(() => canonicalizeOrigin("not-a-url")).toThrow("Origin must be a valid URL or '*'");
      expect(() => canonicalizeOrigin("*.example.com")).toThrow("Origin must be a valid URL or '*'");
      expect(() => canonicalizeOrigin("http://")).toThrow("Origin must not contain a trailing slash or path");
      expect(() => canonicalizeOrigin("https://")).toThrow("Origin must not contain a trailing slash or path");
    });
  });

  describe("tryCanonicalizeOrigin", () => {
    it("returns canonical string for valid origins", () => {
      expect(tryCanonicalizeOrigin("http://LOCALHOST:80")).toBe("http://localhost");
      expect(tryCanonicalizeOrigin("*")).toBe("*");
    });

    it("returns null on invalid origins without throwing", () => {
      expect(tryCanonicalizeOrigin("invalid-origin")).toBeNull();
      expect(tryCanonicalizeOrigin("https://@example.com")).toBeNull();
      expect(tryCanonicalizeOrigin(undefined)).toBeNull();
      expect(tryCanonicalizeOrigin("")).toBeNull();
    });
  });
});
