import crypto from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import {
  endpoints,
  projects,
  requestHistory,
  routes,
  scenarios,
  usageRecords,
  user,
} from "../db/schema.js";
import {
  createRetentionScheduler,
  pruneStaleRequestHistory,
  RETENTION_ADVISORY_LOCK_ID,
} from "./history.retention.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase("History Retention Integration Tests", () => {
  let connection: DatabaseConnection;
  let testUserId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    testUserId = crypto.randomUUID();
    await connection.db.insert(user).values({
      id: testUserId,
      name: "Retention Test User",
      email: `retention-user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  beforeEach(async () => {
    await connection.db.delete(requestHistory);
  });

  afterAll(async () => {
    if (connection) {
      if (testUserId) {
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
      await connection.close();
    }
  });

  async function createTestProjectAndEndpoint(prefix = "retention") {
    const projectId = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectId,
      name: `${prefix}-proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: testUserId,
    });

    const endpointId = crypto.randomUUID();
    const publicId = `ep_ret_${crypto.randomBytes(12).toString("base64url")}`;
    await connection.db.insert(endpoints).values({
      id: endpointId,
      projectId,
      name: "Retention Endpoint",
      publicId,
      isEnabled: true,
    });

    return { projectId, endpointId };
  }

  async function insertHistoryRow(
    projectId: string,
    endpointId: string,
    createdAt: Date,
    overrides: Partial<typeof requestHistory.$inferInsert> = {},
  ) {
    const id = crypto.randomUUID();
    const [inserted] = await connection.db
      .insert(requestHistory)
      .values({
        id,
        projectId,
        endpointId,
        httpMethod: "GET",
        path: "/test-path",
        statusCode: 200,
        durationMs: 42,
        delayMs: 0,
        matched: true,
        createdAt,
        ...overrides,
      })
      .returning();

    return inserted;
  }

  describe("Exact Seven-Day Retention Boundaries", () => {
    it("deletes records strictly older than 7 days and preserves records at or after cutoff", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("boundary");

      // Fixed point in time
      const now = new Date("2026-11-17T12:00:00.000Z");
      // 7 days exact cutoff = 2026-11-10T12:00:00.000Z
      const cutoffMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

      const recordOld1 = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(cutoffMs - 1), // 1ms before cutoff -> STALE
      );
      const recordOld2 = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(cutoffMs - 86_400_000), // 8 days ago -> STALE
      );
      const recordExactCutoff = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(cutoffMs), // Exactly at cutoff -> PRESERVED
      );
      const recordNew1 = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(cutoffMs + 1), // 1ms after cutoff -> PRESERVED
      );
      const recordNew2 = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(now.getTime() - 3_600_000), // 1 hour ago -> PRESERVED
      );

      const result = await pruneStaleRequestHistory(connection.db, {
        now,
        retentionDays: 7,
      });

      expect(result.deletedCount).toBe(2);
      expect(result.batchesRun).toBe(1);
      expect(result.hasMore).toBe(false);
      expect(result.skipped).toBe(false);
      expect(result.cutoffDate.toISOString()).toBe(new Date(cutoffMs).toISOString());

      // Query database to assert exact persistence states
      const remainingRows = await connection.db
        .select({ id: requestHistory.id })
        .from(requestHistory)
        .where(
          inArray(requestHistory.id, [
            recordOld1.id,
            recordOld2.id,
            recordExactCutoff.id,
            recordNew1.id,
            recordNew2.id,
          ]),
        );

      const remainingIds = new Set(remainingRows.map((r) => r.id));
      expect(remainingIds.has(recordOld1.id)).toBe(false);
      expect(remainingIds.has(recordOld2.id)).toBe(false);
      expect(remainingIds.has(recordExactCutoff.id)).toBe(true);
      expect(remainingIds.has(recordNew1.id)).toBe(true);
      expect(remainingIds.has(recordNew2.id)).toBe(true);
    });

    it("respects explicit cutoffDate option when provided", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("explicit-cutoff");

      const explicitCutoff = new Date("2026-11-01T00:00:00.000Z");

      const stale = await insertHistoryRow(
        projectId,
        endpointId,
        new Date("2026-10-31T23:59:59.999Z"),
      );
      const fresh = await insertHistoryRow(
        projectId,
        endpointId,
        new Date("2026-11-01T00:00:00.000Z"),
      );

      const result = await pruneStaleRequestHistory(connection.db, {
        cutoffDate: explicitCutoff,
      });

      expect(result.deletedCount).toBe(1);
      expect(result.cutoffDate.toISOString()).toBe(explicitCutoff.toISOString());

      const [staleCheck] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, stale.id));
      expect(staleCheck).toBeUndefined();

      const [freshCheck] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, fresh.id));
      expect(freshCheck).toBeDefined();
    });
  });

  describe("Bounded Batch Deletion and Max Batches Behavior", () => {
    it("deletes stale records across multiple batches when stale count exceeds batchSize", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("multi-batch");

      const now = new Date("2026-11-17T12:00:00.000Z");
      const staleTime = new Date("2026-11-01T00:00:00.000Z");

      const staleIds: string[] = [];
      for (let i = 0; i < 12; i++) {
        const row = await insertHistoryRow(projectId, endpointId, staleTime);
        staleIds.push(row.id);
      }

      const freshRow = await insertHistoryRow(projectId, endpointId, now);

      // Run with batchSize=5, maxBatches=10 (expects 3 batches: 5 + 5 + 2 = 12)
      const result = await pruneStaleRequestHistory(connection.db, {
        now,
        batchSize: 5,
        maxBatches: 10,
      });

      expect(result.deletedCount).toBe(12);
      expect(result.batchesRun).toBe(3);
      expect(result.hasMore).toBe(false);
      expect(result.skipped).toBe(false);

      const remainingStale = await connection.db
        .select()
        .from(requestHistory)
        .where(inArray(requestHistory.id, staleIds));
      expect(remainingStale).toHaveLength(0);

      const [freshCheck] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, freshRow.id));
      expect(freshCheck).toBeDefined();
    });

    it("caps execution at maxBatches and indicates hasMore=true when more stale records remain", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("max-batches");

      const now = new Date("2026-11-17T12:00:00.000Z");
      const staleTime = new Date("2026-11-01T00:00:00.000Z");

      // Seed 15 stale records
      const staleIds: string[] = [];
      for (let i = 0; i < 15; i++) {
        const row = await insertHistoryRow(projectId, endpointId, staleTime);
        staleIds.push(row.id);
      }

      // Run with batchSize=5, maxBatches=2 (deletes at most 10 records)
      const result1 = await pruneStaleRequestHistory(connection.db, {
        now,
        batchSize: 5,
        maxBatches: 2,
      });

      expect(result1.deletedCount).toBe(10);
      expect(result1.batchesRun).toBe(2);
      expect(result1.hasMore).toBe(true);

      const remainingAfterFirst = await connection.db
        .select()
        .from(requestHistory)
        .where(inArray(requestHistory.id, staleIds));
      expect(remainingAfterFirst).toHaveLength(5);

      // Run second pass to clean up remaining 5 records
      const result2 = await pruneStaleRequestHistory(connection.db, {
        now,
        batchSize: 5,
        maxBatches: 2,
      });

      expect(result2.deletedCount).toBe(5);
      expect(result2.batchesRun).toBe(1);
      expect(result2.hasMore).toBe(false);

      const remainingAfterSecond = await connection.db
        .select()
        .from(requestHistory)
        .where(inArray(requestHistory.id, staleIds));
      expect(remainingAfterSecond).toHaveLength(0);
    });

    it("returns zero deletedCount and hasMore=false when no records are stale", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("no-stale");

      const now = new Date();
      await insertHistoryRow(projectId, endpointId, now);

      const result = await pruneStaleRequestHistory(connection.db, {
        now,
        batchSize: 50,
      });

      expect(result.deletedCount).toBe(0);
      expect(result.batchesRun).toBe(0);
      expect(result.hasMore).toBe(false);
      expect(result.skipped).toBe(false);
    });
  });

  describe("PostgreSQL Advisory Lock & Concurrency Behavior", () => {
    it("skips cleanup cleanly when another transaction holds the advisory lock", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("lock-contention");

      const now = new Date("2026-11-17T12:00:00.000Z");
      const staleRow = await insertHistoryRow(
        projectId,
        endpointId,
        new Date("2026-11-01T00:00:00.000Z"),
      );

      // Open a second independent connection to simulate a concurrent worker/process
      const secondaryConn = createDatabaseConnection(getTestDatabaseUrl());

      try {
        let releaseSecondaryLock: () => void;
        const lockHeldPromise = new Promise<void>((resolve) => {
          releaseSecondaryLock = resolve;
        });

        // Acquire advisory lock in secondaryConn transaction
        const lockAcquiredPromise = new Promise<boolean>((resolve, reject) => {
          void secondaryConn.db
            .transaction(async (tx) => {
              const res = await tx.execute<{ acquired: boolean }>(
                sql`SELECT pg_try_advisory_xact_lock(${RETENTION_ADVISORY_LOCK_ID}::bigint) AS acquired`,
              );
              resolve(Boolean(res.rows[0]?.acquired));
              // Hold transaction open until releaseSecondaryLock is invoked
              await lockHeldPromise;
            })
            .catch(reject);
        });

        const acquiredBySecondary = await lockAcquiredPromise;
        expect(acquiredBySecondary).toBe(true);

        // While secondaryConn holds the lock, primary cleanup attempt must return skipped: true
        const cleanupAttempt = await pruneStaleRequestHistory(connection.db, { now });

        expect(cleanupAttempt.skipped).toBe(true);
        expect(cleanupAttempt.deletedCount).toBe(0);
        expect(cleanupAttempt.batchesRun).toBe(0);

        // The stale record must NOT be deleted yet
        const [stillThere] = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.id, staleRow.id));
        expect(stillThere).toBeDefined();

        // Release the lock from secondaryConn
        releaseSecondaryLock!();
        await new Promise((r) => setTimeout(r, 50));

        // Now that secondaryConn has committed and released the lock, cleanup succeeds
        const secondAttempt = await pruneStaleRequestHistory(connection.db, { now });

        expect(secondAttempt.skipped).toBe(false);
        expect(secondAttempt.deletedCount).toBe(1);

        const [goneNow] = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.id, staleRow.id));
        expect(goneNow).toBeUndefined();
      } finally {
        await secondaryConn.close();
      }
    });
  });

  describe("Preservation of Unrelated Tables and Cascades", () => {
    it("deletes only targeted request_history rows without affecting projects, endpoints, routes, scenarios, or usage records", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("isolation");

      const routeId = crypto.randomUUID();
      await connection.db.insert(routes).values({
        id: routeId,
        endpointId,
        method: "GET",
        path: "/preserved-route",
        isEnabled: true,
      });

      const scenarioId = crypto.randomUUID();
      await connection.db.insert(scenarios).values({
        id: scenarioId,
        routeId,
        name: "Preserved Scenario",
        statusCode: 200,
        isDefault: true,
      });

      const now = new Date("2026-11-17T12:00:00.000Z");
      const usagePeriodStart = new Date("2026-11-01T00:00:00.000Z");
      const usagePeriodEnd = new Date("2026-12-01T00:00:00.000Z");

      const usageRecordId = crypto.randomUUID();
      await connection.db.insert(usageRecords).values({
        id: usageRecordId,
        projectId,
        periodStart: usagePeriodStart,
        periodEnd: usagePeriodEnd,
        requestCount: 42,
        quotaLimit: 10_000,
      });

      const staleRow = await insertHistoryRow(
        projectId,
        endpointId,
        new Date("2026-11-01T00:00:00.000Z"),
        { routeId, scenarioId, scenarioName: "Preserved Scenario" },
      );

      const result = await pruneStaleRequestHistory(connection.db, { now });
      expect(result.deletedCount).toBe(1);

      // Assert requestHistory row was deleted
      const [historyCheck] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, staleRow.id));
      expect(historyCheck).toBeUndefined();

      // Assert all parent resources and usage records remain intact
      const [projectCheck] = await connection.db
        .select()
        .from(projects)
        .where(eq(projects.id, projectId));
      expect(projectCheck).toBeDefined();

      const [endpointCheck] = await connection.db
        .select()
        .from(endpoints)
        .where(eq(endpoints.id, endpointId));
      expect(endpointCheck).toBeDefined();

      const [routeCheck] = await connection.db
        .select()
        .from(routes)
        .where(eq(routes.id, routeId));
      expect(routeCheck).toBeDefined();

      const [scenarioCheck] = await connection.db
        .select()
        .from(scenarios)
        .where(eq(scenarios.id, scenarioId));
      expect(scenarioCheck).toBeDefined();

      const [usageCheck] = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.id, usageRecordId));
      expect(usageCheck?.requestCount).toBe(42);
    });
  });

  describe("Retention Scheduler Integration with PostgreSQL", () => {
    it("runs cleanup automatically on scheduled timer and stops cleanly", async () => {
      const { projectId, endpointId } = await createTestProjectAndEndpoint("scheduler-live");

      // Seed stale record older than 7 days
      const staleRow = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(Date.now() - 10 * 86_400_000),
      );

      const scheduler = createRetentionScheduler({
        db: connection.db,
        initialDelayMs: 25,
        intervalMs: 50,
        retentionDays: 7,
      });

      scheduler.start();

      // Poll until the stale row is deleted by the background scheduler
      const startTime = Date.now();
      let deleted = false;
      while (Date.now() - startTime < 3_000) {
        const [row] = await connection.db
          .select()
          .from(requestHistory)
          .where(eq(requestHistory.id, staleRow.id));

        if (!row) {
          deleted = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 20));
      }

      expect(deleted).toBe(true);

      // Stop the scheduler cleanly
      await scheduler.stop();

      // Seed another stale row after scheduler has stopped
      const postStopStale = await insertHistoryRow(
        projectId,
        endpointId,
        new Date(Date.now() - 10 * 86_400_000),
      );

      // Wait 120ms (longer than interval)
      await new Promise((r) => setTimeout(r, 120));

      // The new stale row must NOT have been deleted because scheduler is stopped
      const [stillPresent] = await connection.db
        .select()
        .from(requestHistory)
        .where(eq(requestHistory.id, postStopStale.id));
      expect(stillPresent).toBeDefined();

      // Clean up postStopStale manually
      await connection.db
        .delete(requestHistory)
        .where(eq(requestHistory.id, postStopStale.id));
    });
  });
});
