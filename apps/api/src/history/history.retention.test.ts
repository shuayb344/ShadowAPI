import { describe, expect, it, vi } from "vitest";

import type { Database } from "../db/client.js";
import {
  calculateRetentionCutoff,
  createRetentionScheduler,
  DEFAULT_PRUNE_BATCH_SIZE,
  DEFAULT_PRUNE_MAX_BATCHES,
  DEFAULT_RETENTION_DAYS,
  DEFAULT_SCHEDULER_INITIAL_DELAY_MS,
  DEFAULT_SCHEDULER_INTERVAL_MS,
} from "./history.retention.js";

describe("History Retention Unit Tests", () => {
  describe("calculateRetentionCutoff", () => {
    it("calculates exact 7-day cutoff by default", () => {
      const now = new Date("2026-11-17T12:00:00.000Z");
      const cutoff = calculateRetentionCutoff(now);

      const expected = new Date("2026-11-10T12:00:00.000Z");
      expect(cutoff.toISOString()).toBe(expected.toISOString());
      expect(now.getTime() - cutoff.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    });

    it("calculates custom retention period in days", () => {
      const now = new Date("2026-11-17T12:00:00.000Z");
      const cutoff1Day = calculateRetentionCutoff(now, 1);
      const cutoff30Days = calculateRetentionCutoff(now, 30);

      expect(cutoff1Day.toISOString()).toBe("2026-11-16T12:00:00.000Z");
      expect(cutoff30Days.toISOString()).toBe("2026-10-18T12:00:00.000Z");
    });

    it("rejects invalid reference dates", () => {
      expect(() => calculateRetentionCutoff(new Date("invalid"))).toThrow(
        "Invalid reference date provided for retention calculation",
      );
    });

    it("rejects non-positive and non-integer retention days", () => {
      const now = new Date();
      expect(() => calculateRetentionCutoff(now, 0)).toThrow(
        "Retention days must be a positive integer",
      );
      expect(() => calculateRetentionCutoff(now, -1)).toThrow(
        "Retention days must be a positive integer",
      );
      expect(() => calculateRetentionCutoff(now, 2.5)).toThrow(
        "Retention days must be a positive integer",
      );
      expect(() => calculateRetentionCutoff(now, NaN)).toThrow(
        "Retention days must be a positive integer",
      );
    });
  });

  describe("Constants and defaults", () => {
    it("exports approved defaults", () => {
      expect(DEFAULT_RETENTION_DAYS).toBe(7);
      expect(DEFAULT_PRUNE_BATCH_SIZE).toBe(500);
      expect(DEFAULT_PRUNE_MAX_BATCHES).toBe(10);
      expect(DEFAULT_SCHEDULER_INITIAL_DELAY_MS).toBe(10_000);
      expect(DEFAULT_SCHEDULER_INTERVAL_MS).toBe(3_600_000);
    });
  });

  describe("createRetentionScheduler", () => {
    function createMockDb(): Database {
      return {
        transaction: vi.fn(),
      } as unknown as Database;
    }

    it("does not start timers when enabled is false", () => {
      vi.useFakeTimers();
      try {
        const mockDb = createMockDb();
        const scheduler = createRetentionScheduler({
          db: mockDb,
          enabled: false,
        });

        scheduler.start();
        expect(scheduler.isRunning()).toBe(false);

        vi.advanceTimersByTime(100_000);
        expect(mockDb.transaction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("is idempotent when start() is called multiple times", () => {
      vi.useFakeTimers();
      try {
        const mockDb = createMockDb();
        const scheduler = createRetentionScheduler({
          db: mockDb,
          initialDelayMs: 1_000,
          intervalMs: 5_000,
        });

        scheduler.start();
        scheduler.start(); // Second call should be a no-op

        expect(scheduler.isRunning()).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("cancels timers cleanly on stop()", async () => {
      vi.useFakeTimers();
      try {
        const mockDb = createMockDb();
        const scheduler = createRetentionScheduler({
          db: mockDb,
          initialDelayMs: 1_000,
        });

        scheduler.start();
        await scheduler.stop();

        vi.advanceTimersByTime(10_000);
        expect(mockDb.transaction).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it("prevents overlapping execution when a cleanup is already in progress", async () => {
      let resolveFirstTransaction: (val: unknown) => void;
      const firstTransactionPromise = new Promise((resolve) => {
        resolveFirstTransaction = resolve;
      });

      const mockDb = {
        transaction: vi.fn().mockImplementationOnce(() => firstTransactionPromise),
      } as unknown as Database;

      const log = vi.fn();
      const scheduler = createRetentionScheduler({
        db: mockDb,
        log,
      });

      // Start first execution (which hangs on unresolved transaction promise)
      const firstRun = scheduler.triggerNow();
      expect(scheduler.isRunning()).toBe(true);

      // Trigger second execution concurrently while first is still running
      const secondRun = await scheduler.triggerNow();

      expect(secondRun.skipped).toBe(true);
      expect(log).toHaveBeenCalledWith(
        "Request history retention cleanup skipped: cleanup already running",
      );

      // Resolve first transaction
      resolveFirstTransaction!({
        deletedCount: 5,
        batchesRun: 1,
        hasMore: false,
        skipped: false,
        cutoffDate: new Date(),
      });

      const firstResult = await firstRun;
      expect(firstResult.deletedCount).toBe(5);
      expect(scheduler.isRunning()).toBe(false);
    });

    it("catches and logs errors without throwing unhandled exceptions", async () => {
      const mockDb = {
        transaction: vi.fn().mockRejectedValue(new Error("Database connection lost")),
      } as unknown as Database;

      const logError = vi.fn();
      const scheduler = createRetentionScheduler({
        db: mockDb,
        logError,
      });

      const result = await scheduler.triggerNow();

      expect(result.skipped).toBe(true);
      expect(result.deletedCount).toBe(0);
      expect(logError).toHaveBeenCalledWith(
        "Failed to execute request history retention cleanup:",
        expect.any(Error),
      );
      expect(scheduler.isRunning()).toBe(false);
    });
  });
});
