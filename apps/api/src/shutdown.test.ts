import { describe, expect, it, vi } from "vitest";

import { createShutdownHandler } from "./shutdown.js";

const never = () => new Promise<void>(() => {});

function createDependencies(overrides: {
  closeHttpServer?: () => Promise<void>;
  drainPendingWork?: () => Promise<void>;
  closeDatabase?: () => Promise<void>;
  stopBackgroundJobs?: () => Promise<void>;
  timeoutMs?: number;
} = {}) {
  return {
    closeHttpServer: vi.fn(overrides.closeHttpServer ?? (async () => {})),
    drainPendingWork: overrides.drainPendingWork ? vi.fn(overrides.drainPendingWork) : undefined,
    closeDatabase: vi.fn(overrides.closeDatabase ?? (async () => {})),
    stopBackgroundJobs: overrides.stopBackgroundJobs ? vi.fn(overrides.stopBackgroundJobs) : undefined,
    forceExit: vi.fn(),
    log: vi.fn(),
    logError: vi.fn(),
    timeoutMs: overrides.timeoutMs ?? 1_000,
  };
}

describe("createShutdownHandler", () => {
  it("closes the HTTP server and the database pool once", async () => {
    const dependencies = createDependencies();
    const shutdown = createShutdownHandler(dependencies);

    await shutdown("SIGTERM");

    expect(dependencies.closeHttpServer).toHaveBeenCalledTimes(1);
    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(dependencies.forceExit).not.toHaveBeenCalled();
  });

  it("does not repeat the shutdown for a second signal", async () => {
    const dependencies = createDependencies();
    const shutdown = createShutdownHandler(dependencies);

    const first = shutdown("SIGTERM");
    const second = shutdown("SIGINT");
    await Promise.all([first, second]);

    expect(first).toBe(second);
    expect(dependencies.closeHttpServer).toHaveBeenCalledTimes(1);
    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(dependencies.log).toHaveBeenCalledTimes(1);
  });

  it("still closes the database pool when the HTTP server fails to close", async () => {
    const dependencies = createDependencies({
      closeHttpServer: async () => {
        throw new Error("server close failed");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await expect(shutdown("SIGTERM")).resolves.toBeUndefined();

    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(dependencies.logError).toHaveBeenCalledWith(
      "Failed to close the HTTP server cleanly:",
      expect.any(Error),
    );
    expect(dependencies.forceExit).not.toHaveBeenCalled();
  });

  it("handles a database close failure without rejecting or forcing an exit", async () => {
    const dependencies = createDependencies({
      closeDatabase: async () => {
        throw new Error("pool close failed");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await expect(shutdown("SIGINT")).resolves.toBeUndefined();

    expect(dependencies.logError).toHaveBeenCalledWith(
      "Failed to close the database pool cleanly:",
      expect.any(Error),
    );
    expect(dependencies.forceExit).not.toHaveBeenCalled();
  });

  it("forces a bounded exit once when graceful shutdown hangs", async () => {
    const dependencies = createDependencies({
      closeHttpServer: never,
      timeoutMs: 10,
    });
    const shutdown = createShutdownHandler(dependencies);

    await shutdown("SIGTERM");
    await shutdown("SIGINT");

    expect(dependencies.forceExit).toHaveBeenCalledTimes(1);
    expect(dependencies.forceExit).toHaveBeenCalledWith(1);
    expect(dependencies.closeHttpServer).toHaveBeenCalledTimes(1);
  });

  it("invokes stopBackgroundJobs before closing HTTP server and database", async () => {
    const callOrder: string[] = [];
    const dependencies = createDependencies({
      stopBackgroundJobs: async () => {
        callOrder.push("backgroundJobs");
      },
      closeHttpServer: async () => {
        callOrder.push("httpServer");
      },
      closeDatabase: async () => {
        callOrder.push("database");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await shutdown("SIGTERM");

    expect(dependencies.stopBackgroundJobs).toHaveBeenCalledTimes(1);
    expect(dependencies.closeHttpServer).toHaveBeenCalledTimes(1);
    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(["backgroundJobs", "httpServer", "database"]);
  });

  it("still closes HTTP server and database when stopBackgroundJobs fails", async () => {
    const dependencies = createDependencies({
      stopBackgroundJobs: async () => {
        throw new Error("failed to stop jobs");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await expect(shutdown("SIGTERM")).resolves.toBeUndefined();

    expect(dependencies.closeHttpServer).toHaveBeenCalledTimes(1);
    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(dependencies.logError).toHaveBeenCalledWith(
      "Failed to stop background jobs cleanly:",
      expect.any(Error),
    );
  });

  it("invokes drainPendingWork after closeHttpServer and before closeDatabase", async () => {
    const callOrder: string[] = [];
    const dependencies = createDependencies({
      stopBackgroundJobs: async () => {
        callOrder.push("backgroundJobs");
      },
      closeHttpServer: async () => {
        callOrder.push("httpServer");
      },
      drainPendingWork: async () => {
        callOrder.push("drain");
      },
      closeDatabase: async () => {
        callOrder.push("database");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await shutdown("SIGTERM");

    expect(dependencies.drainPendingWork).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual([
      "backgroundJobs",
      "httpServer",
      "drain",
      "database",
    ]);
  });

  it("still closes the database pool and logs when drainPendingWork fails", async () => {
    const dependencies = createDependencies({
      drainPendingWork: async () => {
        throw new Error("drain failed");
      },
    });
    const shutdown = createShutdownHandler(dependencies);

    await expect(shutdown("SIGTERM")).resolves.toBeUndefined();

    expect(dependencies.closeDatabase).toHaveBeenCalledTimes(1);
    expect(dependencies.logError).toHaveBeenCalledWith(
      "Failed to drain pending work cleanly:",
      expect.any(Error),
    );
    expect(dependencies.forceExit).not.toHaveBeenCalled();
  });

  it("forces a bounded exit when drainPendingWork hangs", async () => {
    const dependencies = createDependencies({
      drainPendingWork: never,
      timeoutMs: 10,
    });
    const shutdown = createShutdownHandler(dependencies);

    await shutdown("SIGTERM");

    expect(dependencies.forceExit).toHaveBeenCalledTimes(1);
    expect(dependencies.forceExit).toHaveBeenCalledWith(1);
    expect(dependencies.closeDatabase).not.toHaveBeenCalled();
  });
});
