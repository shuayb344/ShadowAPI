import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../db/client.js";
import { usageRecords } from "../db/schema.js";
import {
  DEFAULT_QUOTA_LIMIT,
  type GetProjectUsageOptions,
  type ProjectUsage,
  type QuotaAdmissionOptions,
  type QuotaAdmissionResult,
  type QuotaPeriod,
  type UsageRecordRow,
} from "./quota.types.js";

/**
 * Calculates the UTC calendar-month period for a given timestamp.
 *
 * `periodStart` is the first instant of the UTC month (00:00:00.000Z on day 1).
 * `periodEnd` is the first instant of the subsequent UTC month (00:00:00.000Z on day 1).
 *
 * Uses the half-open interval `[periodStart, periodEnd)`.
 *
 * Note on clock drift: UTC calculation handles timezone differences, calendar month
 * lengths, leap years, and daylight-saving transitions, but relies on the host application
 * server clock.
 */
export function calculateMonthlyQuotaPeriod(now: Date = new Date()): QuotaPeriod {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();

  const periodStart = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0));
  const periodEnd = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0));

  return { periodStart, periodEnd };
}

/**
 * Atomically checks and records quota admission for a project in the current monthly period.
 *
 * Implements atomic, concurrency-safe quota accounting in PostgreSQL using:
 * `INSERT ... ON CONFLICT (project_id, period_start) DO UPDATE ... WHERE ... RETURNING ...`
 *
 * Key guarantees:
 * 1. Initial request on empty period:
 *    - If `defaultQuotaLimit > 0`, inserts with `request_count = 1`. Returns row with `requestCount = 1` (admitted = true).
 *    - If `defaultQuotaLimit <= 0`, inserts with `request_count = 0`. Returns row with `requestCount = 0` (admitted = false).
 * 2. Concurrent first requests (stampede):
 *    - Serialized by the unique constraint on `(project_id, period_start)`.
 *    - One transaction inserts; concurrent transactions take the `DO UPDATE` branch sequentially.
 *    - No duplicate records created, no lost updates.
 * 3. Existing record evaluation & preservation:
 *    - The `DO UPDATE` branch updates `request_count = usage_records.request_count + 1`.
 *    - `quota_limit` is NEVER overwritten; the existing stored `quota_limit` in PostgreSQL remains authoritative.
 *    - Evaluates against the stored `quota_limit`: `WHERE usage_records.request_count < usage_records.quota_limit`.
 * 4. Quota exhaustion and reductions below current usage:
 *    - When `request_count >= quota_limit`, the `WHERE` condition on `DO UPDATE` evaluates to false.
 *    - The row is NOT updated, `request_count` is NOT incremented, and PostgreSQL returns 0 rows (admitted = false).
 */
export async function admitProjectRequest(
  db: Database,
  options: QuotaAdmissionOptions,
): Promise<QuotaAdmissionResult> {
  const now = options.now ?? new Date();
  const defaultQuotaLimit =
    options.defaultQuotaLimit !== undefined
      ? options.defaultQuotaLimit
      : DEFAULT_QUOTA_LIMIT;

  const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);
  const initialCount = defaultQuotaLimit > 0 ? 1 : 0;

  const result = await db.execute<UsageRecordRow>(sql`
    INSERT INTO usage_records (
      project_id,
      period_start,
      period_end,
      request_count,
      quota_limit
    )
    VALUES (
      ${options.projectId}::uuid,
      ${periodStart}::timestamptz,
      ${periodEnd}::timestamptz,
      ${initialCount}::integer,
      ${defaultQuotaLimit}::integer
    )
    ON CONFLICT (project_id, period_start)
    DO UPDATE SET
      request_count = usage_records.request_count + 1,
      updated_at = clock_timestamp()
    WHERE usage_records.request_count < usage_records.quota_limit
    RETURNING
      id,
      project_id AS "projectId",
      period_start AS "periodStart",
      period_end AS "periodEnd",
      request_count AS "requestCount",
      quota_limit AS "quotaLimit";
  `);

  const row = (result.rows && result.rows[0]) as UsageRecordRow | undefined;
  const admitted = Boolean(row && Number(row.requestCount) > 0);

  return {
    admitted,
    requestCount: row?.requestCount !== undefined ? Number(row.requestCount) : undefined,
    quotaLimit: row?.quotaLimit !== undefined ? Number(row.quotaLimit) : undefined,
    periodStart,
    periodEnd,
  };
}

/**
 * Calculates remaining requests and percentage of quota consumed for a given period.
 *
 * Rules:
 * - `remainingRequests = Math.max(0, quotaLimit - requestCount)`
 * - When `quotaLimit === 0`:
 *   - `percentUsed = requestCount > 0 ? 100 : 0`
 * - When `quotaLimit > 0`:
 *   - `percentUsed = Number(((requestCount / quotaLimit) * 100).toFixed(2))`
 * - `percentUsed` is NOT artificially capped at 100 when usage exceeds quota.
 */
export function calculateUsageMetrics(
  requestCount: number,
  quotaLimit: number,
): { remainingRequests: number; percentUsed: number } {
  const remainingRequests = Math.max(0, quotaLimit - requestCount);

  let percentUsed: number;
  if (quotaLimit === 0) {
    percentUsed = requestCount > 0 ? 100 : 0;
  } else {
    percentUsed = Number(((requestCount / quotaLimit) * 100).toFixed(2));
  }

  return { remainingRequests, percentUsed };
}

/**
 * Retrieves the current billing month's request usage and quota for a project without mutating state.
 *
 * Guarantees:
 * - Strictly read-only: does not increment `request_count` or create a row in `usage_records`.
 * - Defaults to `requestCount = 0` and `quotaLimit = DEFAULT_QUOTA_LIMIT` (10,000) when no record exists.
 * - Uses the stored `quota_limit` when an existing usage record is found.
 */
export async function getProjectUsage(
  db: Database,
  options: GetProjectUsageOptions,
): Promise<ProjectUsage> {
  const now = options.now ?? new Date();
  const defaultQuotaLimit =
    options.defaultQuotaLimit !== undefined
      ? options.defaultQuotaLimit
      : DEFAULT_QUOTA_LIMIT;

  const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

  const [row] = await db
    .select({
      requestCount: usageRecords.requestCount,
      quotaLimit: usageRecords.quotaLimit,
    })
    .from(usageRecords)
    .where(
      and(
        eq(usageRecords.projectId, options.projectId),
        eq(usageRecords.periodStart, periodStart),
      ),
    );

  const requestCount = row ? row.requestCount : 0;
  const quotaLimit = row ? row.quotaLimit : defaultQuotaLimit;

  const { remainingRequests, percentUsed } = calculateUsageMetrics(
    requestCount,
    quotaLimit,
  );

  return {
    projectId: options.projectId,
    periodStart,
    periodEnd,
    requestCount,
    quotaLimit,
    remainingRequests,
    percentUsed,
  };
}
