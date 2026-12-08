import { afterEach, describe, expect, it, vi } from "vitest";

import { createDatabaseConnection } from "./client.js";

// Constructing the pool opens no socket: `pg` connects lazily on first query, so
// this URL is never dialed. It deliberately names the disposable test database
// (never the development database) so a query added here later cannot touch
// development data.
const unconnectedPoolUrl =
  process.env.TEST_DATABASE_URL?.trim() ||
  "postgresql://shadowapi:placeholder@127.0.0.1:5432/shadowapi_test";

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
  vi.restoreAllMocks();
});

describe("PostgreSQL pool idle-client error handling", () => {
  it("registers exactly one pool error listener", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);

    expect(pool.listenerCount("error")).toBe(1);
  });

  it("handles an emitted idle-client error without throwing, exiting, or closing the pool", async () => {
    const { pool, close } = createDatabaseConnection(unconnectedPoolUrl);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit").mockImplementation(((
      _code?: number,
    ) => undefined) as never);
    const end = vi.spyOn(pool, "end");

    expect(() => pool.emit("error", idleShutdownError())).not.toThrow();
    expect(() => pool.emit("error", refusedError())).not.toThrow();

    expect(log).toHaveBeenCalledTimes(2);
    expect(exit).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
    expect(pool.listenerCount("error")).toBe(1);

    end.mockRestore();
    await expect(close()).resolves.toBeUndefined();
  });

  it("logs the error code without the driver message, host, port, URL, or password", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    pool.emit("error", idleShutdownError());
    pool.emit("error", refusedError());

    const logged = log.mock.calls.flat().join(" ");

    expect(logged).toContain("57P01");
    expect(logged).toContain("ECONNREFUSED");
    expect(logged).not.toContain("administrator command");
    expect(logged).not.toContain("10.1.2.3");
    expect(logged).not.toContain(":5432");
    expect(logged).not.toContain("postgresql://");
    expect(logged).not.toContain("secret");
  });

  it("logs a codeless connection loss without echoing its message", () => {
    const { pool } = createDatabaseConnection(unconnectedPoolUrl);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    pool.emit("error", new Error("Connection terminated unexpectedly"));

    const logged = log.mock.calls.flat().join(" ");

    expect(logged).toContain("no error code");
    expect(logged).not.toContain("Connection terminated unexpectedly");
  });
});
