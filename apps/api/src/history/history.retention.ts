import { asc, inArray, lt, sql } from "drizzle-orm";

import type { Database } from "../db/client.js";
import { describeDatabaseError } from "../db/errors.js";
import { requestHistory } from "../db/schema.js";
import { getDefaultLogger } from "../logging/logger.js";
import type { PruneHistoryOptions, PruneHistoryResult } from "./history.types.js";

/** Default retention period in calendar days (approved in ADR-013, ADR-016). */
export const DEFAULT_RETENTION_DAYS = 7;

/** Default number of records deleted per batch to prevent long row locks. */
export const DEFAULT_PRUNE_BATCH_SIZE = 500;

/** Default maximum number of batches executed per cleanup run. */
export const DEFAULT_PRUNE_MAX_BATCHES = 10;

/** Default delay before the first cleanup run after server startup (10 seconds). */
export const DEFAULT_SCHEDULER_INITIAL_DELAY_MS = 10_000;

/** Default interval between recurring cleanup runs (1 hour). */
export const DEFAULT_SCHEDULER_INTERVAL_MS = 3_600_000;

/**
 * 64-bit deterministic integer key for PostgreSQL transaction-level advisory locking.
 * Matches ASCII hex 'SHADHIST' (0x5348_4144_4849_5354n = 6001099688407487316n).
 */
export const RETENTION_ADVISORY_LOCK_ID = 6_001_099_688_407_487_316n;

/**
 * Calculates the exact cutoff timestamp for historical record retention.
 * Records created strictly before (`<`) this timestamp are eligible for deletion.
 *
 * @param now Reference point in time
 * @param retentionDays Number of days of history to retain (default 7)
 * @returns Date representing `now - (retentionDays * 24h)`
 */
export function calculateRetentionCutoff(
  now: Date,
  retentionDays: number = DEFAULT_RETENTION_DAYS,
): Date {
  if (isNaN(now.getTime())) {
    throw new Error("Invalid reference date provided for retention calculation");
  }

  if (!Number.isInteger(retentionDays) || retentionDays < 1) {
    throw new Error("Retention days must be a positive integer");
  }

  const durationMs = retentionDays * 24 * 60 * 60 * 1000;
  return new Date(now.getTime() - durationMs);
}

/**
 * Deletes stale request history records older than the retention threshold.
 *
 * Architecture & Concurrency Rules:
 * 1. Safe Transaction-Level Advisory Lock:
 *    Executes inside a database transaction acquiring `pg_try_advisory_xact_lock`.
 *    Because `pg.Pool` distributes pooled queries across multiple connections,
 *    transaction-level locks ensure that the lock is acquired, held, and automatically
 *    released on the exact same checked-out connection, with zero risk of leaked locks.
 * 2. Non-blocking Inter-process Coordination:
 *    If another worker or process is already running a cleanup, `pg_try_advisory_xact_lock`
 *    returns false immediately; the operation exits cleanly without waiting or blocking.
 * 3. Bounded Batch Deletion:
 *    Deletes rows in batches of `batchSize` (default 500), up to `maxBatches` (default 10).
 *    Uses the existing `request_history_created_at_idx` to select IDs, deleting by primary
 *    key to avoid long table locks or WAL spikes.
 * 4. Strict Boundary Preservation:
 *    Only deletes records where `createdAt < cutoffDate`. Records created at or after
 *    the cutoff are strictly preserved.
 */
export async function pruneStaleRequestHistory(
  db: Database,
  options: PruneHistoryOptions = {},
): Promise<PruneHistoryResult> {
  const batchSize = options.batchSize ?? DEFAULT_PRUNE_BATCH_SIZE;
  const maxBatches = options.maxBatches ?? DEFAULT_PRUNE_MAX_BATCHES;

  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error("Batch size must be a positive integer");
  }
  if (!Number.isInteger(maxBatches) || maxBatches < 1) {
    throw new Error("Max batches must be a positive integer");
  }

  const cutoffDate =
    options.cutoffDate ??
    calculateRetentionCutoff(
      options.now ?? new Date(),
      options.retentionDays ?? DEFAULT_RETENTION_DAYS,
    );

  return await db.transaction(async (tx) => {
    // 1. Attempt non-blocking transaction-level advisory lock
    const lockResult = await tx.execute<{ acquired: boolean }>(
      sql`SELECT pg_try_advisory_xact_lock(${RETENTION_ADVISORY_LOCK_ID}::bigint) AS acquired`,
    );

    const acquired = Boolean(lockResult.rows[0]?.acquired);
    if (!acquired) {
      return {
        deletedCount: 0,
        batchesRun: 0,
        hasMore: false,
        skipped: true,
        cutoffDate,
      };
    }

    let totalDeleted = 0;
    let batchesRun = 0;
    let hasMore = false;

    // 2. Execute bounded batch deletions
    for (let i = 0; i < maxBatches; i++) {
      const staleRows = await tx
        .select({ id: requestHistory.id })
        .from(requestHistory)
        .where(lt(requestHistory.createdAt, cutoffDate))
        .orderBy(asc(requestHistory.createdAt))
        .limit(batchSize);

      if (staleRows.length === 0) {
        hasMore = false;
        break;
      }

      const ids = staleRows.map((row) => row.id);
      await tx.delete(requestHistory).where(inArray(requestHistory.id, ids));

      totalDeleted += ids.length;
      batchesRun++;

      // If this batch was smaller than batchSize, we've exhausted all stale rows
      if (ids.length < batchSize) {
        hasMore = false;
        break;
      }

      // If we reached maxBatches and the batch was full, check if more remain
      if (batchesRun === maxBatches) {
        const [remaining] = await tx
          .select({ id: requestHistory.id })
          .from(requestHistory)
          .where(lt(requestHistory.createdAt, cutoffDate))
          .limit(1);

        hasMore = Boolean(remaining);
      }
    }

    return {
      deletedCount: totalDeleted,
      batchesRun,
      hasMore,
      skipped: false,
      cutoffDate,
    };
  });
}

/**
 * Options for configuring the recurring history retention scheduler.
 */
export interface RetentionSchedulerOptions {
  db: Database;
  retentionDays?: number;
  batchSize?: number;
  maxBatches?: number;
  initialDelayMs?: number;
  intervalMs?: number;
  enabled?: boolean;
  log?: (message: string) => void;
  logError?: (message: string, error: unknown) => void;
}

/**
 * Handle for managing the background retention scheduler lifecycle.
 */
export interface RetentionScheduler {
  start: () => void;
  stop: () => Promise<void>;
  triggerNow: () => Promise<PruneHistoryResult>;
  isRunning: () => boolean;
}

/**
 * Creates an in-process retention scheduler for pruning stale request history.
 *
 * Runs once after an initial startup delay, then periodically at the configured interval.
 * Includes in-process mutual exclusion to prevent overlapping executions on slow runs,
 * and integrates with graceful server shutdown.
 */
export function createRetentionScheduler(
  options: RetentionSchedulerOptions,
): RetentionScheduler {
  const {
    db,
    retentionDays = DEFAULT_RETENTION_DAYS,
    batchSize = DEFAULT_PRUNE_BATCH_SIZE,
    maxBatches = DEFAULT_PRUNE_MAX_BATCHES,
    initialDelayMs = DEFAULT_SCHEDULER_INITIAL_DELAY_MS,
    intervalMs = DEFAULT_SCHEDULER_INTERVAL_MS,
    enabled = true,
    log = (msg) =>
      getDefaultLogger().info("history_retention_cleanup", { message: msg }),
    logError = (msg, err) =>
      // Never log the raw error: a database failure carries the host, URL, and
      // sometimes the failing statement.
      getDefaultLogger().error("history_retention_cleanup_failed", {
        message: msg,
        databaseError: describeDatabaseError(err),
      }),
  } = options;

  let timer: NodeJS.Timeout | null = null;
  let activeExecution: Promise<PruneHistoryResult> | null = null;
  let running = false;
  let stopped = false;

  async function executePrune(): Promise<PruneHistoryResult> {
    if (stopped) {
      return {
        deletedCount: 0,
        batchesRun: 0,
        hasMore: false,
        skipped: true,
        cutoffDate: new Date(),
      };
    }

    if (running) {
      log("Request history retention cleanup skipped: cleanup already running");
      return {
        deletedCount: 0,
        batchesRun: 0,
        hasMore: false,
        skipped: true,
        cutoffDate: new Date(),
      };
    }

    running = true;
    try {
      const result = await pruneStaleRequestHistory(db, {
        retentionDays,
        batchSize,
        maxBatches,
      });

      if (!result.skipped && result.deletedCount > 0) {
        log(
          `Request history retention cleanup completed: deleted ${result.deletedCount} records across ${result.batchesRun} batch(es); hasMore: ${result.hasMore}`,
        );
      }

      return result;
    } catch (error) {
      logError("Failed to execute request history retention cleanup:", error);
      return {
        deletedCount: 0,
        batchesRun: 0,
        hasMore: false,
        skipped: true,
        cutoffDate: new Date(),
      };
    } finally {
      running = false;
      activeExecution = null;
    }
  }

  function scheduleNext(delay: number) {
    if (stopped || !enabled) {
      return;
    }

    timer = setTimeout(async () => {
      timer = null;
      activeExecution = executePrune();
      await activeExecution;
      scheduleNext(intervalMs);
    }, delay);

    // Unref timer so it does not block the Node.js event loop from exiting
    timer.unref?.();
  }

  return {
    start: () => {
      if (!enabled || stopped || timer !== null) {
        return;
      }
      scheduleNext(initialDelayMs);
    },

    stop: async () => {
      stopped = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (activeExecution !== null) {
        await activeExecution;
      }
    },

    triggerNow: async () => {
      activeExecution = executePrune();
      return await activeExecution;
    },

    isRunning: () => running,
  };
}
