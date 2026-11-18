/**
 * Representation of a UTC calendar-month quota accounting period.
 *
 * Half-open interval: `[periodStart, periodEnd)`.
 */
export interface QuotaPeriod {
  periodStart: Date;
  periodEnd: Date;
}

/**
 * Options for evaluating and admitting a mock request against a project's monthly quota.
 */
export interface QuotaAdmissionOptions {
  /**
   * Internal UUID of the project owning the mock endpoint.
   */
  projectId: string;

  /**
   * Optional reference timestamp for determining the billing period.
   * Defaults to `new Date()`.
   *
   * Note on clock drift: UTC calculation handles timezone differences, calendar month
   * lengths, leap years, and daylight-saving transitions, but relies on the host application
   * server clock.
   */
  now?: Date;

  /**
   * Default quota limit applied when initializing a new monthly usage record for the project.
   * Defaults to `DEFAULT_QUOTA_LIMIT` (10,000).
   *
   * If a monthly record already exists for the project and period, its stored `quota_limit`
   * remains authoritative on conflict and is NOT overwritten by this value.
   */
  defaultQuotaLimit?: number;
}

/**
 * Result of an atomic quota admission evaluation.
 */
export interface QuotaAdmissionResult {
  /**
   * Whether the request was admitted to execute.
   * `false` indicates that the project's monthly quota has been exhausted or is zero.
   */
  admitted: boolean;

  /**
   * Current accumulated request count for the period after this evaluation.
   * Defined when an admission attempt resolves against a database record.
   */
  requestCount?: number;

  /**
   * Authoritative quota limit for the period.
   * Defined when an admission attempt resolves against a database record.
   */
  quotaLimit?: number;

  /**
   * Beginning of the monthly quota period (inclusive).
   */
  periodStart: Date;

  /**
   * End of the monthly quota period (exclusive).
   */
  periodEnd: Date;
}

/**
 * Options for querying project monthly quota usage without admission or increment.
 */
export interface GetProjectUsageOptions {
  /**
   * Internal UUID of the project.
   */
  projectId: string;

  /**
   * Optional reference timestamp for determining the billing period.
   * Defaults to `new Date()`.
   */
  now?: Date;

  /**
   * Default quota limit applied when no monthly usage record exists yet for the project.
   * Defaults to `DEFAULT_QUOTA_LIMIT` (10,000).
   */
  defaultQuotaLimit?: number;
}

/**
 * Calculated project monthly quota usage representation for retrieval APIs.
 */
export interface ProjectUsage {
  projectId: string;
  periodStart: Date;
  periodEnd: Date;
  requestCount: number;
  quotaLimit: number;
  remainingRequests: number;
  percentUsed: number;
}

/**
 * System-wide default monthly request quota limit per project.
 */
export const DEFAULT_QUOTA_LIMIT = 10_000;

/**
 * Direct projection row returned by the atomic PostgreSQL admission query.
 */
export interface UsageRecordRow extends Record<string, unknown> {
  id: string;
  projectId: string;
  periodStart: Date;
  periodEnd: Date;
  requestCount: number;
  quotaLimit: number;
}
