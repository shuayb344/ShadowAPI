import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLogger,
  getDefaultLogger,
  setDefaultLogger,
} from "../logging/logger.js";
import { createDatabaseConnection } from "./client.js";

// Constructing the pool opens no socket: `pg` connects lazily on first query, so
// this URL is never dialed. It deliberately names the disposable test database
// (never the development database) so a query added here later cannot touch
// development data.
const unconnectedPoolUrl =
  process.env.TEST_DATABASE_URL?.trim() ||
  "postgresql://shadowapi:placeholder@127.0.0.1:5432/shadowapi_test";

const originalLogger = getDefaultLogger();

interface Capture {
  lines: string[];
  records: Record<string, unknown>[];
}

function installCaptureLogger(): Capture {
  const capture: Capture = { lines: [], records: [] };
  const record = (line: string) => {
    capture.lines.push(line);
    capture.records.push(JSON.parse(line) as Record<string, unknown>);
  };

  setDefaultLogger(
    createLogger({
      level: "debug",
      writeStdout: record,
      writeStderr: record,
    }),
  );

  return capture;
}

function idleShutdownError(): Error {
  return Object.assign(
    new Error("terminating connection due to administrator command"),
    {
      name: "error",
      severity: "FATAL",
      code: "57P01",
    },
  );
}

function refusedError(): Error {
  return Object.assign(
    new Error("connect ECONNREFUSED 10.1.2.3:5432"),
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
  vi.restoreAllMocks();
});

describe("PostgreSQL pool idle-client error handling", () => {
  it("registers exactly one pool error listener", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);

    expect(pool.listenerCount("error")).toBe(1);
  });

  it("handles an emitted idle-client error without throwing, exiting, or closing the pool", async () => {
    const { pool, close } = createDatabaseConnection(unconnectedPoolUrl);
    const capture = installCaptureLogger();
    const exit = vi.spyOn(process, "exit").mockImplementation(((
      _code?: number,
    ) => undefined) as never);
    const end = vi.spyOn(pool, "end");

    expect(() => pool.emit("error", idleShutdownError())).not.toThrow();
    expect(() => pool.emit("error", refusedError())).not.toThrow();

    expect(capture.records).toHaveLength(2);
    expect(exit).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    expect(pool.listenerCount("error")).toBe(1);

    end.mockRestore();
    await expect(close()).resolves.toBeUndefined();
  });

  it("writes one structured record per error with only safe database detail", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);
    const capture = installCaptureLogger();

    pool.emit("error", idleShutdownError());
    pool.emit("error", refusedError());

    expect(capture.records).toHaveLength(2);

    // One JSON object per line, with the fixed prefix and one safe field.
    for (const line of capture.lines) {
      expect(typeof JSON.parse(line)).toBe("object");
    }

    expect(capture.records[0]).toEqual({
      time: expect.any(String),
      level: "error",
      service: "shadowapi-api",
      event: "database_pool_idle_client_error",
      databaseError: "code 57P01",
    });
    expect(capture.records[1]).toEqual({
      time: expect.any(String),
      level: "error",
      service: "shadowapi-api",
      event: "database_pool_idle_client_error",
      databaseError: "code ECONNREFUSED",
    });

    for (const record of capture.records) {
      expect(Object.keys(record).sort()).toEqual([
        "databaseError",
        "event",
        "level",
        "service",
        "time",
      ]);
    }

    const serialized = JSON.stringify(capture.records);
    expect(serialized).not.toContain("administrator command");
    expect(serialized).not.toContain("10.1.2.3");
    expect(serialized).not.toContain(":5432");
    expect(serialized).not.toContain("postgresql://");
    expect(serialized).not.toContain("secret");
  });

  it("logs a codeless connection loss without echoing its message", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);
    const capture = installCaptureLogger();

    pool.emit("error", new Error("Connection terminated unexpectedly"));

    expect(capture.records).toHaveLength(1);
    expect(capture.records[0]).toMatchObject({
      event: "database_pool_idle_client_error",
      databaseError: "no error code",
    });

    const serialized = JSON.stringify(capture.records);
    expect(serialized).not.toContain("Connection terminated unexpectedly");
  });
});
