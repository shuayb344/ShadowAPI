import { describe, expect, it } from "vitest";

import type { Database } from "../db/client.js";
import {
  calculateMonthlyQuotaPeriod,
  calculateUsageMetrics,
  getProjectUsage,
} from "./quota.service.js";
import { DEFAULT_QUOTA_LIMIT } from "./quota.types.js";

describe("Monthly Quota Calculation Unit Tests", () => {
  it("exports DEFAULT_QUOTA_LIMIT as 10,000", () => {
    expect(DEFAULT_QUOTA_LIMIT).toBe(10_000);
  });

  describe("calculateMonthlyQuotaPeriod", () => {
    it("computes period for a standard mid-month date", () => {
      const now = new Date("2026-11-17T15:30:00.000Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

      expect(periodStart.toISOString()).toBe("2026-11-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    });

    it("computes period on the exact first millisecond of the month", () => {
      const now = new Date("2026-04-01T00:00:00.000Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

      expect(periodStart.toISOString()).toBe("2026-04-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    });

    it("computes period on the exact last millisecond of the month", () => {
      const now = new Date("2026-04-30T23:59:59.999Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

      expect(periodStart.toISOString()).toBe("2026-04-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2026-05-01T00:00:00.000Z");
    });

    it("correctly handles year boundary at end of December", () => {
      const now = new Date("2026-12-31T23:59:59.999Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

      expect(periodStart.toISOString()).toBe("2026-12-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    });

    it("correctly handles year boundary at start of January", () => {
      const now = new Date("2027-01-01T00:00:00.000Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(now);

      expect(periodStart.toISOString()).toBe("2027-01-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2027-02-01T00:00:00.000Z");
    });

    it("correctly handles leap year February (e.g. 2024)", () => {
      const leapDay = new Date("2024-02-29T12:00:00.000Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(leapDay);

      expect(periodStart.toISOString()).toBe("2024-02-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2024-03-01T00:00:00.000Z");
    });

    it("correctly handles non-leap year February (e.g. 2025)", () => {
      const endOfFeb = new Date("2025-02-28T23:59:59.999Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(endOfFeb);

      expect(periodStart.toISOString()).toBe("2025-02-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2025-03-01T00:00:00.000Z");
    });

    it("correctly handles quad-century leap year (e.g. 2000)", () => {
      const quadCenturyLeap = new Date("2000-02-29T23:59:59.999Z");
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod(quadCenturyLeap);

      expect(periodStart.toISOString()).toBe("2000-02-01T00:00:00.000Z");
      expect(periodEnd.toISOString()).toBe("2000-03-01T00:00:00.000Z");
    });

    it("defaults to current date when now is omitted", () => {
      const before = new Date();
      const { periodStart, periodEnd } = calculateMonthlyQuotaPeriod();
      const after = new Date();

      expect(periodStart.getTime()).toBeLessThanOrEqual(before.getTime());
      expect(periodEnd.getTime()).toBeGreaterThan(after.getTime());
      expect(periodStart.getUTCDate()).toBe(1);
      expect(periodStart.getUTCHours()).toBe(0);
      expect(periodStart.getUTCMinutes()).toBe(0);
      expect(periodStart.getUTCSeconds()).toBe(0);
      expect(periodStart.getUTCMilliseconds()).toBe(0);
    });
  });

  describe("calculateUsageMetrics", () => {
    it("returns 0% and full remaining requests when requestCount is 0", () => {
      const metrics = calculateUsageMetrics(0, 10_000);
      expect(metrics).toEqual({
        remainingRequests: 10_000,
        percentUsed: 0,
      });
    });

    it("returns accurate percentUsed and remainingRequests for normal usage", () => {
      const metrics = calculateUsageMetrics(150, 10_000);
      expect(metrics).toEqual({
        remainingRequests: 9850,
        percentUsed: 1.5,
      });
    });

    it("returns 100% and 0 remaining when usage exactly matches quotaLimit", () => {
      const metrics = calculateUsageMetrics(10_000, 10_000);
      expect(metrics).toEqual({
        remainingRequests: 0,
        percentUsed: 100,
      });
    });

    it("does not artificially cap percentUsed at 100 when usage exceeds quota", () => {
      const metrics = calculateUsageMetrics(150, 100);
      expect(metrics).toEqual({
        remainingRequests: 0,
        percentUsed: 150,
      });

      const metricsLarge = calculateUsageMetrics(10_500, 10_000);
      expect(metricsLarge).toEqual({
        remainingRequests: 0,
        percentUsed: 105,
      });
    });

    it("handles zero quotaLimit with zero requests", () => {
      const metrics = calculateUsageMetrics(0, 0);
      expect(metrics).toEqual({
        remainingRequests: 0,
        percentUsed: 0,
      });
    });

    it("handles zero quotaLimit with positive requests", () => {
      const metrics = calculateUsageMetrics(5, 0);
      expect(metrics).toEqual({
        remainingRequests: 0,
        percentUsed: 100,
      });
    });

    it("rounds percentUsed to two decimal places", () => {
      expect(calculateUsageMetrics(1, 3)).toEqual({
        remainingRequests: 2,
        percentUsed: 33.33,
      });

      expect(calculateUsageMetrics(2, 3)).toEqual({
        remainingRequests: 1,
        percentUsed: 66.67,
      });

      expect(calculateUsageMetrics(1, 7)).toEqual({
        remainingRequests: 6,
        percentUsed: 14.29,
      });
    });
  });

  describe("getProjectUsage", () => {
    it("returns default zero usage and DEFAULT_QUOTA_LIMIT when no row exists", async () => {
      const mockDb = {
        select: () => ({
          from: () => ({
            where: async () => [],
          }),
        }),
      } as unknown as Database;

      const projectId = "123e4567-e89b-12d3-a456-426614174000";
      const now = new Date("2026-11-18T10:00:00.000Z");

      const usage = await getProjectUsage(mockDb, { projectId, now });

      expect(usage).toEqual({
        projectId,
        periodStart: new Date("2026-11-01T00:00:00.000Z"),
        periodEnd: new Date("2026-12-01T00:00:00.000Z"),
        requestCount: 0,
        quotaLimit: DEFAULT_QUOTA_LIMIT,
        remainingRequests: 10_000,
        percentUsed: 0,
      });
    });

    it("respects custom defaultQuotaLimit when no row exists", async () => {
      const mockDb = {
        select: () => ({
          from: () => ({
            where: async () => [],
          }),
        }),
      } as unknown as Database;

      const projectId = "123e4567-e89b-12d3-a456-426614174000";
      const now = new Date("2026-11-18T10:00:00.000Z");

      const usage = await getProjectUsage(mockDb, {
        projectId,
        now,
        defaultQuotaLimit: 5000,
      });

      expect(usage).toEqual({
        projectId,
        periodStart: new Date("2026-11-01T00:00:00.000Z"),
        periodEnd: new Date("2026-12-01T00:00:00.000Z"),
        requestCount: 0,
        quotaLimit: 5000,
        remainingRequests: 5000,
        percentUsed: 0,
      });
    });

    it("returns stored requestCount and quotaLimit when a row exists", async () => {
      const mockDb = {
        select: () => ({
          from: () => ({
            where: async () => [
              { requestCount: 150, quotaLimit: 10_000 },
            ],
          }),
        }),
      } as unknown as Database;

      const projectId = "123e4567-e89b-12d3-a456-426614174000";
      const now = new Date("2026-11-18T10:00:00.000Z");

      const usage = await getProjectUsage(mockDb, { projectId, now });

      expect(usage).toEqual({
        projectId,
        periodStart: new Date("2026-11-01T00:00:00.000Z"),
        periodEnd: new Date("2026-12-01T00:00:00.000Z"),
        requestCount: 150,
        quotaLimit: 10_000,
        remainingRequests: 9850,
        percentUsed: 1.5,
      });
    });

    it("preserves stored quotaLimit even if defaultQuotaLimit differs", async () => {
      const mockDb = {
        select: () => ({
          from: () => ({
            where: async () => [
              { requestCount: 500, quotaLimit: 25_000 },
            ],
          }),
        }),
      } as unknown as Database;

      const projectId = "123e4567-e89b-12d3-a456-426614174000";
      const now = new Date("2026-11-18T10:00:00.000Z");

      const usage = await getProjectUsage(mockDb, {
        projectId,
        now,
        defaultQuotaLimit: 10_000,
      });

      expect(usage.quotaLimit).toBe(25_000);
      expect(usage.requestCount).toBe(500);
      expect(usage.remainingRequests).toBe(24_500);
      expect(usage.percentUsed).toBe(2);
    });
  });
});
