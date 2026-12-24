import { and, desc, eq, sql } from "drizzle-orm";

import type { Database } from "../db/client.js";
import { requestHistory } from "../db/schema.js";
import type {
  GetEndpointHistoryInput,
  GetEndpointHistoryResult,
  RecordMockRequestHistoryInput,
  RequestHistoryRecord,
  WaitForHistoryOptions,
} from "./history.types.js";

/**
 * Sanitizes an incoming request path for historical logging.
 *
 * Guarantees that query strings and fragment identifiers (which may contain
 * API keys, tokens, or PII) are strictly stripped from the recorded path.
 */
export function sanitizeHistoryPath(rawPath: string): string {
  let cleanPath = rawPath.trim();

  // Strip query string if present
  const queryIndex = cleanPath.indexOf("?");
  if (queryIndex !== -1) {
    cleanPath = cleanPath.slice(0, queryIndex);
  }

  // Strip fragment identifier if present
  const hashIndex = cleanPath.indexOf("#");
  if (hashIndex !== -1) {
    cleanPath = cleanPath.slice(0, hashIndex);
  }

  if (!cleanPath.startsWith("/")) {
    cleanPath = `/${cleanPath}`;
  }

  return cleanPath || "/";
}

/**
 * Persists a metadata-only request execution record into the `request_history` table.
 *
 * Requirements:
 * - Adheres strictly to ADR-009: Persists metadata only. Never stores request bodies,
 *   response bodies, query parameters, cookies, or authorization headers.
 * - Enforces check constraints (`durationMs >= 0`, `delayMs >= 0`, allowed `failureType` values).
 * - Normalized path is guaranteed to be query-string-free.
 */
export async function recordMockRequestHistory(
  db: Database,
  input: RecordMockRequestHistoryInput,
): Promise<RequestHistoryRecord> {
  const sanitizedPath = sanitizeHistoryPath(input.path);
  const durationMs = Math.max(0, Math.round(input.durationMs));
  const delayMs = Math.max(0, Math.round(input.delayMs ?? 0));
  const statusCode = input.statusCode ?? null;
  const failureType = input.failureType ?? null;

  const [inserted] = await db
    .insert(requestHistory)
    .values({
      projectId: input.projectId,
      endpointId: input.endpointId,
      routeId: input.routeId ?? null,
      scenarioId: input.scenarioId ?? null,
      scenarioName: input.scenarioName ?? null,
      httpMethod: input.httpMethod.toUpperCase(),
      path: sanitizedPath,
      statusCode,
      durationMs,
      delayMs,
      matched: input.matched,
      failureType,
      createdAt: input.createdAt ?? new Date(),
    })
    .returning();

  return inserted;
}

/**
 * Bounded polling helper for integration tests to synchronize with asynchronous database writes.
 *
 * Avoids unbounded polling or arbitrary long sleeps by checking at bounded intervals up to `timeoutMs`.
 */
export async function waitForHistoryRecord(
  db: Database,
  options: WaitForHistoryOptions,
): Promise<RequestHistoryRecord> {
  const timeoutMs = options.timeoutMs ?? 2_000;
  const intervalMs = options.intervalMs ?? 25;
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const conditions = [eq(requestHistory.projectId, options.projectId)];

    if (options.endpointId) {
      conditions.push(eq(requestHistory.endpointId, options.endpointId));
    }
    if (options.routeId) {
      conditions.push(eq(requestHistory.routeId, options.routeId));
    }
    if (options.scenarioId) {
      conditions.push(eq(requestHistory.scenarioId, options.scenarioId));
    }
    if (options.failureType !== undefined) {
      if (options.failureType === null) {
        // null failure type
        conditions.push(eq(requestHistory.failureType, options.failureType as never));
      } else {
        conditions.push(eq(requestHistory.failureType, options.failureType));
      }
    }
    if (options.statusCode !== undefined) {
      if (options.statusCode === null) {
        conditions.push(eq(requestHistory.statusCode, options.statusCode as never));
      } else {
        conditions.push(eq(requestHistory.statusCode, options.statusCode));
      }
    }

    const records = await db
      .select()
      .from(requestHistory)
      .where(and(...conditions))
      .orderBy(desc(requestHistory.createdAt))
      .limit(1);

    if (records.length > 0) {
      return records[0];
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(
    `Timed out waiting for request_history record for project ${options.projectId} after ${timeoutMs}ms`,
  );
}

/**
 * Bounded polling helper for integration tests expecting a specific number of history records.
 */
export async function waitForHistoryRecords(
  db: Database,
  projectId: string,
  expectedCount: number,
  timeoutMs = 2_000,
  intervalMs = 25,
): Promise<RequestHistoryRecord[]> {
  const startTime = Date.now();

  while (Date.now() - startTime < timeoutMs) {
    const records = await db
      .select()
      .from(requestHistory)
      .where(eq(requestHistory.projectId, projectId))
      .orderBy(desc(requestHistory.createdAt));

    if (records.length >= expectedCount) {
      return records;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error(
    `Timed out waiting for ${expectedCount} request_history records for project ${projectId} after ${timeoutMs}ms`,
  );
}

/**
 * Retrieves paginated request history records for an endpoint, applying optional filters.
 *
 * Requirements:
 * - Scoped strictly to `endpointId`.
 * - Applies identical filters to both the total count query and the records query.
 * - Orders records deterministically by `createdAt DESC, id DESC`.
 * - Strictly projects all 14 metadata fields, never sensitive data.
 * - Returns `total` and `hasMore` within the pagination metadata.
 */
export async function getEndpointHistory(
  db: Database,
  input: GetEndpointHistoryInput,
): Promise<GetEndpointHistoryResult> {
  const whereConditions = [eq(requestHistory.endpointId, input.endpointId)];

  if (input.filters?.routeId) {
    whereConditions.push(eq(requestHistory.routeId, input.filters.routeId));
  }
  if (input.filters?.scenarioId) {
    whereConditions.push(eq(requestHistory.scenarioId, input.filters.scenarioId));
  }
  if (input.filters?.statusCode !== undefined) {
    whereConditions.push(eq(requestHistory.statusCode, input.filters.statusCode));
  }
  if (input.filters?.httpMethod) {
    whereConditions.push(eq(requestHistory.httpMethod, input.filters.httpMethod));
  }
  if (input.filters?.failureType) {
    whereConditions.push(eq(requestHistory.failureType, input.filters.failureType));
  }

  const combinedWhere = and(...whereConditions);

  // 1. Total count query with identical filters
  const [countResult] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(requestHistory)
    .where(combinedWhere);
  const total = countResult?.count ?? 0;

  // 2. Paginated records query with identical filters and deterministic tie-breaking
  const records = await db
    .select({
      id: requestHistory.id,
      projectId: requestHistory.projectId,
      endpointId: requestHistory.endpointId,
      routeId: requestHistory.routeId,
      scenarioId: requestHistory.scenarioId,
      scenarioName: requestHistory.scenarioName,
      httpMethod: requestHistory.httpMethod,
      path: requestHistory.path,
      statusCode: requestHistory.statusCode,
      durationMs: requestHistory.durationMs,
      delayMs: requestHistory.delayMs,
      matched: requestHistory.matched,
      failureType: requestHistory.failureType,
      createdAt: requestHistory.createdAt,
    })
    .from(requestHistory)
    .where(combinedWhere)
    .orderBy(desc(requestHistory.createdAt), desc(requestHistory.id))
    .limit(input.limit)
    .offset(input.offset);

  const hasMore = input.offset + records.length < total;

  return {
    records,
    pagination: {
      limit: input.limit,
      offset: input.offset,
      total,
      hasMore,
    },
  };
}
