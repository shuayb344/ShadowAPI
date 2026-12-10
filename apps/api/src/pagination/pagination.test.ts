import { describe, expect, it } from "vitest";

import {
  buildPagination,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  paginationQuerySchema,
} from "./pagination.js";

describe("paginationQuerySchema", () => {
  it("defaults to limit 50 and offset 0 when the query is empty", () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 50, offset: 0 });
    expect(DEFAULT_PAGE_LIMIT).toBe(50);
  });

  it("accepts the maximum limit of 100", () => {
    expect(paginationQuerySchema.parse({ limit: "100", offset: "5" })).toEqual({
      limit: 100,
      offset: 5,
    });
    expect(MAX_PAGE_LIMIT).toBe(100);
  });

  it("rejects a limit above the maximum", () => {
    const result = paginationQuerySchema.safeParse({ limit: "101" });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("Limit must be at most 100");
  });

  it.each(["0", "-1", "1.5", "abc", ""])(
    "rejects invalid limit %j",
    (limit) => {
      expect(paginationQuerySchema.safeParse({ limit }).success).toBe(false);
    },
  );

  it.each(["-1", "0.5", "abc", ""])("rejects invalid offset %j", (offset) => {
    expect(paginationQuerySchema.safeParse({ offset }).success).toBe(false);
  });

  it("rejects unknown query parameters", () => {
    expect(
      paginationQuerySchema.safeParse({ limit: "10", cursor: "abc" }).success,
    ).toBe(false);
  });
});

describe("buildPagination", () => {
  it("reports hasMore while rows remain after the page", () => {
    expect(buildPagination(50, 0, 120, 50)).toEqual({
      limit: 50,
      offset: 0,
      total: 120,
      hasMore: true,
    });
  });

  it("reports the final page when offset plus returned rows covers the total", () => {
    expect(buildPagination(50, 100, 120, 20)).toEqual({
      limit: 50,
      offset: 100,
      total: 120,
      hasMore: false,
    });
  });

  it("reports an empty collection", () => {
    expect(buildPagination(50, 0, 0, 0)).toEqual({
      limit: 50,
      offset: 0,
      total: 0,
      hasMore: false,
    });
  });

  it("reports no more rows when the offset is past the end", () => {
    expect(buildPagination(50, 200, 120, 0).hasMore).toBe(false);
  });
});
