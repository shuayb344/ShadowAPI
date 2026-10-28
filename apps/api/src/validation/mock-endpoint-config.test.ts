import { describe, expect, it } from "vitest";

import { mockEndpointConfigSchema } from "./mock-endpoint-config.js";

const validConfig = {
  method: "GET",
  path: "/api/users",
  statusCode: 200,
  responseBody: { ok: true },
  delayMs: 100,
};

function parse(overrides: Record<string, unknown> = {}) {
  return mockEndpointConfigSchema.safeParse({ ...validConfig, ...overrides });
}

describe("mockEndpointConfigSchema", () => {
  describe("valid configuration", () => {
    it("accepts a valid minimal configuration", () => {
      const result = parse();

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual(validConfig);
      }
    });

    it.each(["GET", "POST", "PUT", "PATCH", "DELETE"])(
      "accepts the %s method",
      (method) => {
        expect(parse({ method }).success).toBe(true);
      },
    );

    it.each(["/", "/api/v1/users", "/users/123", "/a-b_c.d~e"])(
      "accepts the path %s",
      (path) => {
        expect(parse({ path }).success).toBe(true);
      },
    );

    it.each([200, 201, 299, 400, 404, 500, 599])(
      "accepts status code %i",
      (statusCode) => {
        expect(parse({ statusCode }).success).toBe(true);
      },
    );

    it.each([0, 1, 250, 9_999, 10_000])(
      "accepts delay %i ms",
      (delayMs) => {
        expect(parse({ delayMs }).success).toBe(true);
      },
    );
  });

  describe("unsupported methods", () => {
    it.each(["get", "HEAD", "OPTIONS", "TRACE", "CONNECT", ""])(
      "rejects the %s method",
      (method) => {
        expect(parse({ method }).success).toBe(false);
      },
    );
  });

  describe("invalid paths", () => {
    it.each([
      "api/users",
      "",
      " /leading-space",
      "/api?query=1",
      "/api#fragment",
      "/api users",
      "/api\tusers",
      "/api\nusers",
    ])("rejects the path %j", (path) => {
      expect(parse({ path }).success).toBe(false);
    });
  });

  describe("informational status codes", () => {
    const informationalStatusCodes = Array.from(
      { length: 100 },
      (_, index) => 100 + index,
    );

    it.each(informationalStatusCodes)(
      "rejects the 1xx status code %i",
      (statusCode) => {
        expect(parse({ statusCode }).success).toBe(false);
        expect(parse({ statusCode, responseBody: null }).success).toBe(false);
      },
    );
  });

  describe("invalid status codes", () => {
    it.each([99, 600, 0, -100, 200.5, Number.NaN, Infinity, "200", null])(
      "rejects status code %s",
      (statusCode) => {
        expect(parse({ statusCode }).success).toBe(false);
      },
    );
  });

  describe("invalid delays", () => {
    it.each([-1, -0.5, 1.5, 10_001, 100_000, Number.NaN, Infinity, "100", null])(
      "rejects delay %s",
      (delayMs) => {
        expect(parse({ delayMs }).success).toBe(false);
      },
    );
  });

  describe("JSON response bodies", () => {
    it.each([
      ["object", { ok: true, nested: { list: [1, null, false] } }],
      ["array", [1, "two", false, null, { three: 3 }]],
      ["string", "plain string"],
      ["number", 42],
      ["zero", 0],
      ["negative fraction", -1.5],
      ["boolean true", true],
      ["boolean false", false],
      ["null", null],
    ])("accepts a %s response body", (_label, responseBody) => {
      expect(parse({ responseBody }).success).toBe(true);
    });

    it.each([
      ["undefined", undefined],
      ["NaN", Number.NaN],
      ["Infinity", Infinity],
      ["function", () => "not json"],
      ["bigint", 1n],
    ])("rejects a %s response body", (_label, responseBody) => {
      expect(parse({ responseBody }).success).toBe(false);
    });
  });

  describe("serialized response body size", () => {
    it("accepts a body exactly at the 64 KiB limit", () => {
      const responseBody = "a".repeat(65_534);

      expect(JSON.stringify(responseBody)).toHaveLength(65_536);
      expect(parse({ responseBody }).success).toBe(true);
    });

    it("rejects a body one byte over the 64 KiB limit", () => {
      const responseBody = "a".repeat(65_535);

      expect(JSON.stringify(responseBody)).toHaveLength(65_537);
      expect(parse({ responseBody }).success).toBe(false);
    });

    it("measures UTF-8 bytes rather than string length", () => {
      const responseBody = "é".repeat(32_768);

      expect(responseBody.length).toBeLessThan(65_536);
      expect(Buffer.byteLength(JSON.stringify(responseBody), "utf8")).toBe(
        65_538,
      );
      expect(parse({ responseBody }).success).toBe(false);
    });

    it("accepts a multibyte body exactly at the byte limit", () => {
      const responseBody = "é".repeat(32_767);

      expect(Buffer.byteLength(JSON.stringify(responseBody), "utf8")).toBe(
        65_536,
      );
      expect(parse({ responseBody }).success).toBe(true);
    });
  });

  describe("unknown and server-managed fields", () => {
    it("rejects unknown fields", () => {
      expect(parse({ extra: true }).success).toBe(false);
    });

    it.each(["id", "ownerId", "projectId", "endpointId", "createdAt", "updatedAt"])(
      "rejects the server-managed field %s",
      (field) => {
        expect(parse({ [field]: "server-managed" }).success).toBe(false);
      },
    );
  });

  describe("invalid configuration objects", () => {
    it.each([null, undefined, [], "config", 42])(
      "rejects %s",
      (input) => {
        expect(mockEndpointConfigSchema.safeParse(input).success).toBe(false);
      },
    );

    it("rejects an empty object", () => {
      expect(mockEndpointConfigSchema.safeParse({}).success).toBe(false);
    });
  });

  describe("bodyless status codes", () => {
    it.each([204, 205, 304])(
      "accepts status %i with a null body",
      (statusCode) => {
        expect(parse({ statusCode, responseBody: null }).success).toBe(true);
      },
    );

    it.each([204, 205, 304])(
      "rejects status %i with a non-null body instead of dropping it",
      (statusCode) => {
        const result = parse({ statusCode, responseBody: { ok: true } });

        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues.some((issue) =>
            issue.path.includes("responseBody"),
          )).toBe(true);
        }
      },
    );

    it("allows a null body with a body-capable status", () => {
      expect(parse({ statusCode: 200, responseBody: null }).success).toBe(true);
    });
  });
});
