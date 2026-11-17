import { describe, expect, it } from "vitest";

import { calculateMonthlyQuotaPeriod } from "./quota.service.js";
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
});
