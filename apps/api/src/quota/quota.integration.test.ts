import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  createDatabaseConnection,
  type DatabaseConnection,
} from "../db/client.js";
import { getTestDatabaseUrl } from "../db/config.js";
import { projects, usageRecords, user } from "../db/schema.js";
import { admitProjectRequest } from "./quota.service.js";
import { DEFAULT_QUOTA_LIMIT } from "./quota.types.js";

// Skip suite cleanly when TEST_DATABASE_URL is not configured
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase("Atomic Monthly Quota Admission Service", () => {
  let connection: DatabaseConnection;
  let testUserId: string;

  beforeAll(async () => {
    const url = getTestDatabaseUrl();
    connection = createDatabaseConnection(url);

    // Create a dedicated test user for all quota integration tests
    testUserId = crypto.randomUUID();
    await connection.db.insert(user).values({
      id: testUserId,
      name: "Quota Test User",
      email: `quota-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });

  afterAll(async () => {
    if (connection) {
      if (testUserId) {
        // Cascade deletion cleans up all created projects and usage records
        await connection.db.delete(user).where(eq(user.id, testUserId));
      }
      await connection.close();
    }
  });

  async function createTestProject(namePrefix = "quota-proj"): Promise<string> {
    const projectId = crypto.randomUUID();
    await connection.db.insert(projects).values({
      id: projectId,
      name: `${namePrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerId: testUserId,
    });
    return projectId;
  }

  describe("First-request initialization and sequential increments", () => {
    it("initializes a new usage record with request_count = 1 and DEFAULT_QUOTA_LIMIT (10,000)", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      const result = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
      });

      expect(result.admitted).toBe(true);
      expect(result.requestCount).toBe(1);
      expect(result.quotaLimit).toBe(DEFAULT_QUOTA_LIMIT);
      expect(result.periodStart.toISOString()).toBe("2026-11-01T00:00:00.000Z");
      expect(result.periodEnd.toISOString()).toBe("2026-12-01T00:00:00.000Z");

      // Verify row in database
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(1);
      expect(rows[0].quotaLimit).toBe(10_000);
      expect(rows[0].periodStart.toISOString()).toBe("2026-11-01T00:00:00.000Z");
      expect(rows[0].periodEnd.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    });

    it("sequentially increments requestCount on subsequent requests within the same period", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      const res1 = await admitProjectRequest(connection.db, { projectId, now: testTime });
      expect(res1.admitted).toBe(true);
      expect(res1.requestCount).toBe(1);

      const res2 = await admitProjectRequest(connection.db, { projectId, now: testTime });
      expect(res2.admitted).toBe(true);
      expect(res2.requestCount).toBe(2);

      const res3 = await admitProjectRequest(connection.db, { projectId, now: testTime });
      expect(res3.admitted).toBe(true);
      expect(res3.requestCount).toBe(3);

      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(3);
    });

    it("respects custom defaultQuotaLimit on initialization", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      const result = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 500,
      });

      expect(result.admitted).toBe(true);
      expect(result.requestCount).toBe(1);
      expect(result.quotaLimit).toBe(500);

      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].quotaLimit).toBe(500);
    });
  });

  describe("Zero-quota edge cases (Point 1)", () => {
    it("rejects an initial request when defaultQuotaLimit = 0 and establishes record with 0 usage", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      const result = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 0,
      });

      expect(result.admitted).toBe(false);
      expect(result.requestCount).toBe(0);
      expect(result.quotaLimit).toBe(0);

      // Verify row in database: established with count 0 and limit 0
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(0);
      expect(rows[0].quotaLimit).toBe(0);

      // A second request with defaultQuotaLimit = 0 is also rejected without positive increments
      const secondResult = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 0,
      });

      expect(secondResult.admitted).toBe(false);

      const rowsAfter = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rowsAfter[0].requestCount).toBe(0);
    });

    it("evaluates stored quota_limit authoritatively on existing record even when defaultQuotaLimit = 0 is supplied", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");
      const periodStart = new Date("2026-11-01T00:00:00.000Z");
      const periodEnd = new Date("2026-12-01T00:00:00.000Z");

      // Pre-insert an existing monthly usage record with request_count = 5, quota_limit = 10,000
      await connection.db.insert(usageRecords).values({
        id: crypto.randomUUID(),
        projectId,
        periodStart,
        periodEnd,
        requestCount: 5,
        quotaLimit: 10_000,
      });

      // Call admitProjectRequest with defaultQuotaLimit: 0
      const result = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 0,
      });

      // ON CONFLICT must trigger and evaluate the stored quota_limit (10,000)
      expect(result.admitted).toBe(true);
      expect(result.requestCount).toBe(6);
      expect(result.quotaLimit).toBe(10_000);

      // Verify stored quota_limit was NOT overwritten by 0
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(6);
      expect(rows[0].quotaLimit).toBe(10_000);
    });
  });

  describe("Quota saturation and boundary enforcement", () => {
    it("admits requests up to quota limit and rejects immediately once exhausted without incrementing usage", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      // Quota limit = 3
      const res1 = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 3,
      });
      expect(res1.admitted).toBe(true);
      expect(res1.requestCount).toBe(1);

      const res2 = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 3,
      });
      expect(res2.admitted).toBe(true);
      expect(res2.requestCount).toBe(2);

      const res3 = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 3,
      });
      expect(res3.admitted).toBe(true);
      expect(res3.requestCount).toBe(3);

      // Request 4 exceeds limit (3 of 3 consumed) -> must be rejected
      const res4 = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 3,
      });
      expect(res4.admitted).toBe(false);

      // Request 5 also rejected
      const res5 = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
        defaultQuotaLimit: 3,
      });
      expect(res5.admitted).toBe(false);

      // Database verification: requestCount remains strictly 3 (never increments past limit)
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(3);
      expect(rows[0].quotaLimit).toBe(3);
    });

    it("rejects requests and preserves usage when quota is reduced below current usage", async () => {
      const projectId = await createTestProject();
      const testTime = new Date("2026-11-17T12:00:00.000Z");
      const periodStart = new Date("2026-11-01T00:00:00.000Z");
      const periodEnd = new Date("2026-12-01T00:00:00.000Z");

      // Pre-insert a record with 5 consumed requests out of 10
      const [record] = await connection.db
        .insert(usageRecords)
        .values({
          id: crypto.randomUUID(),
          projectId,
          periodStart,
          periodEnd,
          requestCount: 5,
          quotaLimit: 10,
        })
        .returning();

      // Lower quota limit to 3 (below current usage of 5)
      await connection.db
        .update(usageRecords)
        .set({ quotaLimit: 3 })
        .where(eq(usageRecords.id, record.id));

      // Attempt admission
      const result = await admitProjectRequest(connection.db, {
        projectId,
        now: testTime,
      });

      expect(result.admitted).toBe(false);

      // Verify requestCount was not mutated
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(5);
      expect(rows[0].quotaLimit).toBe(3);
    });
  });

  describe("Multi-period and project isolation", () => {
    it("creates independent usage records for distinct monthly periods", async () => {
      const projectId = await createTestProject();

      // Month 1: November 2026
      const novTime = new Date("2026-11-15T10:00:00.000Z");
      const resNov1 = await admitProjectRequest(connection.db, { projectId, now: novTime });
      const resNov2 = await admitProjectRequest(connection.db, { projectId, now: novTime });
      expect(resNov1.admitted).toBe(true);
      expect(resNov2.requestCount).toBe(2);

      // Month 2: December 2026
      const decTime = new Date("2026-12-05T10:00:00.000Z");
      const resDec1 = await admitProjectRequest(connection.db, { projectId, now: decTime });
      expect(resDec1.admitted).toBe(true);
      expect(resDec1.requestCount).toBe(1);
      expect(resDec1.periodStart.toISOString()).toBe("2026-12-01T00:00:00.000Z");

      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(2);
      const novRow = rows.find((r) => r.periodStart.toISOString() === "2026-11-01T00:00:00.000Z");
      const decRow = rows.find((r) => r.periodStart.toISOString() === "2026-12-01T00:00:00.000Z");

      expect(novRow?.requestCount).toBe(2);
      expect(decRow?.requestCount).toBe(1);
    });

    it("maintains strict isolation between different projects", async () => {
      const projectAId = await createTestProject("proj-a");
      const projectBId = await createTestProject("proj-b");
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      // Project A has quota 1 and exhausts it
      const resA1 = await admitProjectRequest(connection.db, {
        projectId: projectAId,
        now: testTime,
        defaultQuotaLimit: 1,
      });
      expect(resA1.admitted).toBe(true);

      const resA2 = await admitProjectRequest(connection.db, {
        projectId: projectAId,
        now: testTime,
        defaultQuotaLimit: 1,
      });
      expect(resA2.admitted).toBe(false);

      // Project B has quota 10 and is completely unaffected by Project A's exhaustion
      const resB1 = await admitProjectRequest(connection.db, {
        projectId: projectBId,
        now: testTime,
        defaultQuotaLimit: 10,
      });
      expect(resB1.admitted).toBe(true);
      expect(resB1.requestCount).toBe(1);
    });
  });

  describe("High concurrency and atomic race conditions", () => {
    it("handles 20 concurrent first requests on an uninitialized project without duplicates or lost counts", async () => {
      const projectId = await createTestProject("conc-init");
      const testTime = new Date("2026-11-17T12:00:00.000Z");

      // Dispatch 20 simultaneous admission requests on a fresh project with no usage record
      const results = await Promise.all(
        Array.from({ length: 20 }, () =>
          admitProjectRequest(connection.db, {
            projectId,
            now: testTime,
            defaultQuotaLimit: 10_000,
          }),
        ),
      );

      // All 20 requests must be admitted
      const admittedCount = results.filter((r) => r.admitted).length;
      expect(admittedCount).toBe(20);

      // All returned request counts must be distinct from 1 to 20
      const counts = results.map((r) => r.requestCount).sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(counts).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));

      // Database verification: exactly ONE row exists, with requestCount = 20
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(20);
      expect(rows[0].quotaLimit).toBe(10_000);
    });

    it("enforces exact quota limit under high concurrency: exactly limit admitted, remaining rejected", async () => {
      const projectId = await createTestProject("conc-limit");
      const testTime = new Date("2026-11-17T12:00:00.000Z");
      const quotaLimit = 7;

      // Dispatch 25 simultaneous requests against a quota limit of 7
      const results = await Promise.all(
        Array.from({ length: 25 }, () =>
          admitProjectRequest(connection.db, {
            projectId,
            now: testTime,
            defaultQuotaLimit: quotaLimit,
          }),
        ),
      );

      const admittedResults = results.filter((r) => r.admitted);
      const rejectedResults = results.filter((r) => !r.admitted);

      expect(admittedResults).toHaveLength(7);
      expect(rejectedResults).toHaveLength(18);

      // Admitted request counts must span exactly 1 through 7
      const admittedCounts = admittedResults
        .map((r) => r.requestCount)
        .sort((a, b) => (a ?? 0) - (b ?? 0));
      expect(admittedCounts).toEqual([1, 2, 3, 4, 5, 6, 7]);

      // Database verification: final requestCount in PostgreSQL is exactly 7 (never 8 or 25)
      const rows = await connection.db
        .select()
        .from(usageRecords)
        .where(eq(usageRecords.projectId, projectId));

      expect(rows).toHaveLength(1);
      expect(rows[0].requestCount).toBe(7);
      expect(rows[0].quotaLimit).toBe(7);
    });
  });
});
