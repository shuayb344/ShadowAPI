import { describe, expect, it } from "vitest";

import {
  appendVaryOrigin,
  canonicalizeOrigin,
  isValidHttpHeaderToken,
  matchCorsOrigin,
  mergeVaryHeaders,
  parseAndValidateAccessControlRequestHeaders,
  tryCanonicalizeOrigin,
} from "./cors.utils.js";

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

  describe("isValidHttpHeaderToken", () => {
    it("accepts valid RFC 9110 HTTP header tokens", () => {
      expect(isValidHttpHeaderToken("authorization")).toBe(true);
      expect(isValidHttpHeaderToken("Authorization")).toBe(true);
      expect(isValidHttpHeaderToken("x-api-key")).toBe(true);
      expect(isValidHttpHeaderToken("content-type")).toBe(true);
      expect(isValidHttpHeaderToken("x_custom-header.1")).toBe(true);
      expect(isValidHttpHeaderToken("!#$%&'*+-.^_`|~")).toBe(true);
    });

    it("rejects tokens with whitespace, control characters, or non-token characters", () => {
      expect(isValidHttpHeaderToken("")).toBe(false);
      expect(isValidHttpHeaderToken(" ")).toBe(false);
      expect(isValidHttpHeaderToken("foo bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo:bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo/bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo;bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo,bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo?bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo@bar")).toBe(false);
      expect(isValidHttpHeaderToken("foo\rbar")).toBe(false);
      expect(isValidHttpHeaderToken("foo\nbar")).toBe(false);
      expect(isValidHttpHeaderToken("foo\tbar")).toBe(false);
      expect(isValidHttpHeaderToken("foo\x00bar")).toBe(false);
    });
  });

  describe("parseAndValidateAccessControlRequestHeaders", () => {
    it("returns empty array for absent, null, or empty string values", () => {
      expect(parseAndValidateAccessControlRequestHeaders(undefined)).toEqual([]);
      // @ts-expect-error testing null input
      expect(parseAndValidateAccessControlRequestHeaders(null)).toEqual([]);
      expect(parseAndValidateAccessControlRequestHeaders("")).toEqual([]);
      expect(parseAndValidateAccessControlRequestHeaders("   ")).toEqual([]);
    });

    it("parses single and multiple valid requested header names", () => {
      expect(parseAndValidateAccessControlRequestHeaders("authorization")).toEqual([
        "authorization",
      ]);
      expect(
        parseAndValidateAccessControlRequestHeaders("authorization, x-api-key, Content-Type"),
      ).toEqual(["authorization", "x-api-key", "Content-Type"]);
      expect(
        parseAndValidateAccessControlRequestHeaders(["authorization", "x-api-key"]),
      ).toEqual(["authorization", "x-api-key"]);
    });

    it("rejects malformed header lists with null", () => {
      expect(parseAndValidateAccessControlRequestHeaders("foo,,bar")).toBeNull();
      expect(parseAndValidateAccessControlRequestHeaders("foo,")).toBeNull();
      expect(parseAndValidateAccessControlRequestHeaders(",foo")).toBeNull();
      expect(parseAndValidateAccessControlRequestHeaders("foo;bar")).toBeNull();
      expect(parseAndValidateAccessControlRequestHeaders("foo bar")).toBeNull();
      expect(parseAndValidateAccessControlRequestHeaders("foo\r\nbar")).toBeNull();
    });
  });

  describe("appendVaryOrigin", () => {
    it("returns 'Origin' when existing Vary is empty, undefined, or null", () => {
      expect(appendVaryOrigin(undefined)).toBe("Origin");
      expect(appendVaryOrigin(null)).toBe("Origin");
      expect(appendVaryOrigin("")).toBe("Origin");
    });

    it("appends 'Origin' when other tokens exist", () => {
      expect(appendVaryOrigin("Accept-Encoding")).toBe("Accept-Encoding, Origin");
      expect(appendVaryOrigin("Accept-Encoding, User-Agent")).toBe(
        "Accept-Encoding, User-Agent, Origin",
      );
    });

    it("preserves '*' without appending 'Origin'", () => {
      expect(appendVaryOrigin("*")).toBe("*");
      expect(appendVaryOrigin("*, Accept-Encoding")).toBe("*, Accept-Encoding");
    });

    it("does not duplicate 'Origin' if already present (case-insensitive)", () => {
      expect(appendVaryOrigin("Origin")).toBe("Origin");
      expect(appendVaryOrigin("origin")).toBe("origin");
      expect(appendVaryOrigin("Accept-Encoding, Origin")).toBe("Accept-Encoding, Origin");
      expect(appendVaryOrigin("Accept-Encoding, origin")).toBe("Accept-Encoding, origin");
    });
  });

  describe("mergeVaryHeaders", () => {
    it("returns scenario value when current Vary is empty", () => {
      expect(mergeVaryHeaders(undefined, "User-Agent")).toBe("User-Agent");
      expect(mergeVaryHeaders("", "User-Agent")).toBe("User-Agent");
    });

    it("preserves '*' if either current or scenario value contains '*'", () => {
      expect(mergeVaryHeaders("*", "User-Agent")).toBe("*");
      expect(mergeVaryHeaders("Origin", "*")).toBe("*");
      expect(mergeVaryHeaders("Origin", "User-Agent, *")).toBe("*");
    });

    it("detects '*' among all parsed existing Vary tokens and normalizes to '*'", () => {
      expect(mergeVaryHeaders("*, Accept-Encoding", "User-Agent")).toBe("*");
      expect(mergeVaryHeaders("Accept-Encoding, *", "User-Agent")).toBe("*");
      expect(mergeVaryHeaders("*, Origin", "User-Agent")).toBe("*");
    });

    it("normalizes to '*' when scenario Vary contains wildcard alongside other tokens", () => {
      expect(mergeVaryHeaders("Origin", "*, Accept-Encoding")).toBe("*");
      expect(mergeVaryHeaders("Accept-Encoding", "User-Agent, *")).toBe("*");
      expect(mergeVaryHeaders(undefined, "*, Accept-Encoding")).toBe("*");
    });

    it("never appends Origin when existing Vary contains wildcard token", () => {
      expect(mergeVaryHeaders("*, Accept-Encoding", "Origin")).toBe("*");
      expect(mergeVaryHeaders("Accept-Encoding, *", "origin")).toBe("*");
    });

    it("merges scenario tokens with current tokens without duplicating", () => {
      expect(mergeVaryHeaders("Origin", "User-Agent")).toBe("Origin, User-Agent");
      expect(mergeVaryHeaders("Origin", "origin, User-Agent")).toBe("Origin, User-Agent");
      expect(mergeVaryHeaders("Accept-Encoding, Origin", "User-Agent, accept-encoding")).toBe(
        "Accept-Encoding, Origin, User-Agent",
      );
    });
  });

  describe("matchCorsOrigin", () => {
    const rules = [
      { origin: "https://app.example.com", allowCredentials: true },
      { origin: "http://localhost:3000", allowCredentials: false },
      { origin: "*", allowCredentials: false },
    ];

    it("returns null when origin header is absent or empty", () => {
      expect(matchCorsOrigin(rules, undefined)).toBeNull();
      expect(matchCorsOrigin(rules, "")).toBeNull();
    });

    it("returns null when origin is malformed", () => {
      expect(matchCorsOrigin(rules, "not-a-valid-origin")).toBeNull();
      expect(matchCorsOrigin(rules, "https://@evil.com")).toBeNull();
      expect(matchCorsOrigin(rules, "http://example.com/subpath")).toBeNull();
    });

    it("matches exact origin with credentials if configured", () => {
      const match = matchCorsOrigin(rules, "https://app.example.com");
      expect(match).toEqual({
        origin: "https://app.example.com",
        allowCredentials: true,
      });
    });

    it("exact match takes precedence over wildcard rule", () => {
      const match = matchCorsOrigin(rules, "https://APP.EXAMPLE.COM:443");
      expect(match).toEqual({
        origin: "https://app.example.com",
        allowCredentials: true,
      });
    });

    it("falls back to wildcard '*' when exact origin is not configured", () => {
      const match = matchCorsOrigin(rules, "https://other-domain.org");
      expect(match).toEqual({
        origin: "*",
        allowCredentials: false,
      });
    });

    it("wildcard fallback never enables credentials", () => {
      const match = matchCorsOrigin(rules, "http://unknown.com:8080");
      expect(match).toEqual({
        origin: "*",
        allowCredentials: false,
      });
    });

    it("returns null when origin is not configured and no wildcard rule exists", () => {
      const exactOnlyRules = [
        { origin: "https://app.example.com", allowCredentials: true },
      ];
      expect(matchCorsOrigin(exactOnlyRules, "https://unauthorized.com")).toBeNull();
    });
  });
});
