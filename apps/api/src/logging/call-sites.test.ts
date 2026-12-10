import type { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import type { Database } from "../db/client.js";
import { createDatabaseReadinessCheck } from "../health/readiness.js";
import { createRetentionScheduler } from "../history/history.retention.js";
import { createPendingHistoryTracker } from "../history/history.tracker.js";
import {
  createLogger,
  getDefaultLogger,
  setDefaultLogger,
  type Logger,
} from "./logger.js";

const originalLogger = getDefaultLogger();

interface Capture {
  records: Record<string, unknown>[];
}

function installCaptureLogger(): Capture {
  const capture: Capture = { records: [] };
  const logger: Logger = createLogger({
    level: "debug",
    now: () => new Date("2026-04-05T06:07:08.009Z"),
    writeStdout: (line) => capture.records.push(JSON.parse(line) as Record<string, unknown>),
    writeStderr: (line) => capture.records.push(JSON.parse(line) as Record<string, unknown>),
  });
  setDefaultLogger(logger);

  return capture;
}

function connectionRefusedError(): Error {
  return Object.assign(
    new Error("connect ECONNREFUSED 10.1.2.3:5432 password=hunter2"),
    {
      code: "ECONNREFUSED",
      errno: -111,
      syscall: "connect",
      address: "10.1.2.3",
      port: 5432,
    },
  );
}

afterEach(() => {
  setDefaultLogger(originalLogger);
});

describe("readiness default logging", () => {
  it("writes a structured readiness_check_failed record with the code only", async () => {
    const capture = installCaptureLogger();
    const error = connectionRefusedError();
    const probe = createDatabaseReadinessCheck({
      connect: async () => {
        throw error;
      },
    } as unknown as Pick<Pool, "connect">);

    await expect(probe()).rejects.toBe(error);

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "error",
      service: "shadowapi-api",
      event: "readiness_check_failed",
      databaseError: "code ECONNREFUSED",
    });

    const serialized = JSON.stringify(capture.records);
    expect(serialized).not.toContain("10.1.2.3");
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain(":5432");
  });

  it("writes one structured readiness_check_passed record per transition", async () => {
    const capture = installCaptureLogger();
    const probe = createDatabaseReadinessCheck({
      connect: async () => ({ query: async () => ({}), release: () => {} }),
    } as unknown as Pick<Pool, "connect">);

    await probe();
    await probe();

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "info",
      event: "readiness_check_passed",
    });
  });
});

describe("history tracker default logging", () => {
  it("writes a structured history_write_failed record instead of a raw error", async () => {
    const capture = installCaptureLogger();
    const tracker = createPendingHistoryTracker();

    await tracker.track(Promise.reject(connectionRefusedError()));

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "error",
      event: "history_write_failed",
      databaseError: "code ECONNREFUSED",
    });
    expect(JSON.stringify(capture.records)).not.toContain("10.1.2.3");
    expect(capture.records[0]?.stack).toBeUndefined();
  });
});

describe("history retention default logging", () => {
  it("writes a structured failure record with a sanitized database description", async () => {
    const capture = installCaptureLogger();
    const scheduler = createRetentionScheduler({
      db: {
        transaction: async () => {
          throw connectionRefusedError();
        },
      } as unknown as Database,
    });

    const result = await scheduler.triggerNow();

    expect(result.skipped).toBe(true);
    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "error",
      event: "history_retention_cleanup_failed",
      databaseError: "code ECONNREFUSED",
    });

    const serialized = JSON.stringify(capture.records);
    expect(serialized).not.toContain("10.1.2.3");
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("postgresql://");
  });

  it("writes a structured record for a skipped overlapping run", async () => {
    const capture = installCaptureLogger();
    let release!: (value: unknown) => void;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const scheduler = createRetentionScheduler({
      db: { transaction: () => pending } as unknown as Database,
    });

    const first = scheduler.triggerNow();
    await scheduler.triggerNow();
    release({
      deletedCount: 0,
      batchesRun: 0,
      hasMore: false,
      skipped: false,
      cutoffDate: new Date(),
    });
    await first;

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      level: "info",
      event: "history_retention_cleanup",
      message: "Request history retention cleanup skipped: cleanup already running",
    });
  });
});
