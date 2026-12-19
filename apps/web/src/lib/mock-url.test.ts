import { describe, expect, it } from "vitest";

import { buildMockBaseUrl, normalizeMockBaseOrigin } from "./mock-url";

describe("normalizeMockBaseOrigin", () => {
  it("normalizes a valid production HTTPS URL", () => {
    expect(normalizeMockBaseOrigin("https://api.shadowapi.com")).toBe(
      "https://api.shadowapi.com",
    );
  });

  it("normalizes a local development HTTP URL", () => {
    expect(normalizeMockBaseOrigin("http://127.0.0.1:3001")).toBe(
      "http://127.0.0.1:3001",
    );
  });

  it("strips trailing slashes and whitespace", () => {
    expect(normalizeMockBaseOrigin("  https://api.shadowapi.com/  ")).toBe(
      "https://api.shadowapi.com",
    );
    expect(normalizeMockBaseOrigin("http://localhost:3001///")).toBe(
      "http://localhost:3001",
    );
  });

  it("returns null for missing, blank, or invalid URLs", () => {
    expect(normalizeMockBaseOrigin(undefined)).toBeNull();
    expect(normalizeMockBaseOrigin(null)).toBeNull();
    expect(normalizeMockBaseOrigin("")).toBeNull();
    expect(normalizeMockBaseOrigin("   ")).toBeNull();
    expect(normalizeMockBaseOrigin("not-a-url")).toBeNull();
    expect(normalizeMockBaseOrigin("ftp://api.shadowapi.com")).toBeNull();
    expect(
      normalizeMockBaseOrigin("https://user:pass@api.shadowapi.com"),
    ).toBeNull();
    expect(normalizeMockBaseOrigin("https://api.shadowapi.com/v1")).toBeNull();
    expect(
      normalizeMockBaseOrigin("https://api.shadowapi.com?foo=bar"),
    ).toBeNull();
    expect(normalizeMockBaseOrigin("https://api.shadowapi.com#hash")).toBeNull();
  });
});

describe("buildMockBaseUrl", () => {
  it("constructs complete production URL", () => {
    expect(
      buildMockBaseUrl("https://api.shadowapi.com", "ep_1234567890abcdef"),
    ).toEqual({
      url: "https://api.shadowapi.com/mock/ep_1234567890abcdef",
      isAbsoluteHttpUrl: true,
    });
  });

  it("constructs complete local development URL", () => {
    expect(
      buildMockBaseUrl("http://127.0.0.1:3001", "ep_1234567890abcdef"),
    ).toEqual({
      url: "http://127.0.0.1:3001/mock/ep_1234567890abcdef",
      isAbsoluteHttpUrl: true,
    });
  });

  it("normalizes trailing slashes on the base URL", () => {
    expect(
      buildMockBaseUrl("https://api.shadowapi.com/", "ep_1234567890abcdef"),
    ).toEqual({
      url: "https://api.shadowapi.com/mock/ep_1234567890abcdef",
      isAbsoluteHttpUrl: true,
    });
  });

  it("falls back to relative /mock path when base URL is missing or invalid", () => {
    expect(buildMockBaseUrl(undefined, "ep_1234567890abcdef")).toEqual({
      url: "/mock/ep_1234567890abcdef",
      isAbsoluteHttpUrl: false,
    });
    expect(buildMockBaseUrl("not-a-url", "ep_1234567890abcdef")).toEqual({
      url: "/mock/ep_1234567890abcdef",
      isAbsoluteHttpUrl: false,
    });
  });

  it("safely encodes special characters in publicId", () => {
    expect(
      buildMockBaseUrl("https://api.shadowapi.com", "ep_abc/123?x=1#frag"),
    ).toEqual({
      url: "https://api.shadowapi.com/mock/ep_abc%2F123%3Fx%3D1%23frag",
      isAbsoluteHttpUrl: true,
    });
  });
});
