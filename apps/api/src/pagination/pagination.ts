import { z } from "zod";

/**
 * Shared pagination contract for management collection endpoints.
 *
 * Approved limits (ADR-027): default page size 50, maximum 100, minimum 1.
 * The offset must be a non-negative integer. Unknown query parameters are
 * rejected, matching the existing history endpoint convention.
 */

export const MIN_PAGE_LIMIT = 1;
export const MAX_PAGE_LIMIT = 100;
export const DEFAULT_PAGE_LIMIT = 50;

/**
 * Converts empty or whitespace-only strings to `Number.NaN` so `z.coerce.number()`
 * rejects them instead of silently coercing `""` or `" "` to `0`.
 */
function rejectBlankString(value: unknown): unknown {
  return typeof value === "string" && value.trim() === "" ? Number.NaN : value;
}

export const paginationQuerySchema = z.strictObject({
  limit: z.preprocess(
    rejectBlankString,
    z.coerce
      .number({ error: "Limit must be a number" })
      .int("Limit must be an integer")
      .min(MIN_PAGE_LIMIT, `Limit must be at least ${MIN_PAGE_LIMIT}`)
      .max(MAX_PAGE_LIMIT, `Limit must be at most ${MAX_PAGE_LIMIT}`)
      .default(DEFAULT_PAGE_LIMIT),
  ),
  offset: z.preprocess(
    rejectBlankString,
    z.coerce
      .number({ error: "Offset must be a number" })
      .int("Offset must be an integer")
      .min(0, "Offset must be non-negative")
      .default(0),
  ),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export interface PaginationMetadata {
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

/**
 * Builds the pagination block returned with every collection response.
 *
 * `total` is the parent-scoped row count for the same filter, so `hasMore`
 * never requires loading the collection to compute.
 */
export function buildPagination(
  limit: number,
  offset: number,
  total: number,
  returnedCount: number,
): PaginationMetadata {
  return {
    limit,
    offset,
    total,
    hasMore: offset + returnedCount < total,
  };
}
