import type { Pool, PoolClient } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_READINESS_TIMEOUT_MS,
  createDatabaseReadinessCheck,
} from "./readiness.js";

interface FakeClient {
  query: ReturnType<typeof vi.fn>;
  release: ReturnType<typeof vi.fn>;
}

function createFakeClient(): FakeClient {
  return {
    query: vi.fn(async () => ({ rows: [{ "?column?": 1 }] })),
    release: vi.fn(),
  };
}

function createFakePool(client: FakeClient = createFakeClient()) {
  const connect = vi.fn(async () => client as unknown as PoolClient);

  return {
    pool: { connect } as unknown as Pick<Pool, "connect">,
    connect,
    client,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function connectionRefusedError(): Error {
  return Object.assign(
    new Error("connect ECONNREFUSED 10.1.2.3:5432 password=secret"),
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
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("createDatabaseReadinessCheck", () => {
  it("runs SELECT 1 and releases the client when the database answers", async () => {
    const { pool, connect, client } = createFakePool();
    const log = vi.fn();
    const logError = vi.fn();
    const probe = createDatabaseReadinessCheck(pool, { log, logError });

    await expect(probe()).resolves.toBeUndefined();

    expect(connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledWith("select 1");
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]?.[0]).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(logError).not.toHaveBeenCalled();
  });

  it("rejects and logs a sanitized transition when acquisition fails", async () => {
    const client = createFakeClient();
    const error = connectionRefusedError();
    const connect = vi.fn(async () => {
      throw error;
    });
    const pool = { connect } as unknown as Pick<Pool, "connect">;
    const log = vi.fn();
    const logError = vi.fn();
    const probe = createDatabaseReadinessCheck(pool, { log, logError });

    await expect(probe()).rejects.toBe(error);

    expect(connect).toHaveBeenCalledTimes(1);
    expect(client.query).not.toHaveBeenCalled();
    expect(client.release).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("destroys the connection when the query fails", async () => {
    const client = createFakeClient();
    const error = Object.assign(new Error("terminating connection"), {
      severity: "FATAL",
      code: "57P01",
    });
    client.query.mockRejectedValue(error);
    const { pool } = createFakePool(client);
    const probe = createDatabaseReadinessCheck(pool, {
      log: vi.fn(),
      logError: vi.fn(),
    });

    await expect(probe()).rejects.toBe(error);

    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]?.[0]).toBe(error);
  });

  it("uses a fixed 2000 ms deadline and rejects when acquisition does not finish", async () => {
    expect(DEFAULT_READINESS_TIMEOUT_MS).toBe(2_000);

    vi.useFakeTimers();
    const gate = deferred<PoolClient>();
    const client = createFakeClient();
    const connect = vi.fn(() => gate.promise);
    const probe = createDatabaseReadinessCheck(
      { connect } as unknown as Pick<Pool, "connect">,
      { log: vi.fn(), logError: vi.fn() },
    );

    let error: unknown;
    const outcome = probe().catch((caught: unknown) => {
      error = caught;
    });

    await vi.advanceTimersByTimeAsync(1_999);
    expect(error).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    await outcome;

    expect(error).toMatchObject({ code: "READINESS_TIMEOUT" });
    expect(client.query).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("releases a client that arrives after the deadline without querying it", async () => {
    vi.useFakeTimers();
    const gate = deferred<PoolClient>();
    const client = createFakeClient();
    const connect = vi.fn(() => gate.promise);
    const probe = createDatabaseReadinessCheck(
      { connect } as unknown as Pick<Pool, "connect">,
      { log: vi.fn(), logError: vi.fn() },
    );

    let error: unknown;
    const outcome = probe().catch((caught: unknown) => {
      error = caught;
    });

    await vi.advanceTimersByTimeAsync(2_000);
    await outcome;

    expect(error).toMatchObject({ code: "READINESS_TIMEOUT" });
    expect(client.release).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalled();

    // The pool may hand over a connection after the response is already sent.
    gate.resolve(client as unknown as PoolClient);
    await vi.advanceTimersByTimeAsync(0);

    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.query).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("destroys the connection when the query exceeds the deadline", async () => {
    vi.useFakeTimers();
    const client = createFakeClient();
    client.query.mockImplementation(() => new Promise(() => {}) as never);
    const { pool } = createFakePool(client);
    const probe = createDatabaseReadinessCheck(pool, {
      log: vi.fn(),
      logError: vi.fn(),
    });

    let error: unknown;
    const outcome = probe().catch((caught: unknown) => {
      error = caught;
    });

    await vi.advanceTimersByTimeAsync(2_000);
    await outcome;

    expect(error).toMatchObject({ code: "READINESS_TIMEOUT" });
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]?.[0]).toMatchObject({
      code: "READINESS_TIMEOUT",
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not start a query when the deadline expired after acquisition", async () => {
    vi.useFakeTimers();
    const { pool, client } = createFakePool();
    const probe = createDatabaseReadinessCheck(pool, {
      timeoutMs: 0,
      log: vi.fn(),
      logError: vi.fn(),
    });

    let error: unknown;
    const outcome = probe().catch((caught: unknown) => {
      error = caught;
    });
    await outcome;

    expect(error).toMatchObject({ code: "READINESS_TIMEOUT" });
    expect(client.query).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]?.[0]).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts a new probe after a timed-out check", async () => {
    vi.useFakeTimers();
    const gate = deferred<PoolClient>();
    const client = createFakeClient();
    const connect = vi
      .fn()
      .mockReturnValueOnce(gate.promise)
      .mockResolvedValueOnce(client as unknown as PoolClient);
    const probe = createDatabaseReadinessCheck(
      { connect } as unknown as Pick<Pool, "connect">,
      { log: vi.fn(), logError: vi.fn() },
    );

    const first = probe().catch((caught: unknown) => caught);
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(first).resolves.toMatchObject({ code: "READINESS_TIMEOUT" });
    expect(connect).toHaveBeenCalledTimes(1);

    await expect(probe()).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(2);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("shares one in-flight check between concurrent callers", async () => {
    vi.useFakeTimers();
    const gate = deferred<PoolClient>();
    const client = createFakeClient();
    const connect = vi.fn(() => gate.promise);
    const probe = createDatabaseReadinessCheck(
      { connect } as unknown as Pick<Pool, "connect">,
      { log: vi.fn(), logError: vi.fn() },
    );

    const first = probe();
    const second = probe();

    expect(connect).toHaveBeenCalledTimes(1);

    gate.resolve(client as unknown as PoolClient);
    await vi.advanceTimersByTimeAsync(0);

    await expect(Promise.all([first, second])).resolves.toEqual([
      undefined,
      undefined,
    ]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("clears both deadline timers after success and after failure", async () => {
    vi.useFakeTimers();

    const success = createFakePool();
    const passingProbe = createDatabaseReadinessCheck(success.pool, {
      log: vi.fn(),
      logError: vi.fn(),
    });
    await passingProbe();
    expect(vi.getTimerCount()).toBe(0);

    const failure = createFakePool();
    failure.client.query.mockRejectedValue(new Error("query failed"));
    const failingProbe = createDatabaseReadinessCheck(failure.pool, {
      log: vi.fn(),
      logError: vi.fn(),
    });
    await expect(failingProbe()).rejects.toThrow("query failed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs only state transitions with sanitized error descriptions", async () => {
    const error = connectionRefusedError();
    const client = createFakeClient();
    const connect = vi
      .fn()
      .mockRejectedValueOnce(error)
      .mockResolvedValue(client as unknown as PoolClient);
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const infoLog = vi.spyOn(console, "log").mockImplementation(() => {});
    const probe = createDatabaseReadinessCheck({
      connect,
    } as unknown as Pick<Pool, "connect">);

    await expect(probe()).rejects.toBe(error);
    await expect(probe()).resolves.toBeUndefined();
    await expect(probe()).resolves.toBeUndefined();

    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(infoLog).toHaveBeenCalledTimes(1);

    const logged = errorLog.mock.calls.flat().join(" ");
    expect(logged).toContain("code ECONNREFUSED");
    for (const fragment of [
      "10.1.2.3",
      "5432",
      "password",
      "secret",
      "connect ECONNREFUSED 10.1.2.3",
    ]) {
      expect(logged).not.toContain(fragment);
    }
  });

  it("logs repeated failures only once until the state recovers", async () => {
    const error = connectionRefusedError();
    const connect = vi.fn(async () => {
      throw error;
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const probe = createDatabaseReadinessCheck({
      connect,
    } as unknown as Pick<Pool, "connect">);

    await expect(probe()).rejects.toBe(error);
    await expect(probe()).rejects.toBe(error);

    expect(errorLog).toHaveBeenCalledTimes(1);
  });
});
