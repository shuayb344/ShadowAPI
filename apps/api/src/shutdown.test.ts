import { describe, expect, it, vi } from "vitest";

import { createShutdownHandler } from "./shutdown.js";

const never = () => new Promise<void>(() => {});

function createDependencies(overrides: {
  closeHttpServer?: () => Promise<void>;
  closeDatabase?: () => Promise<void>;
  timeoutMs?: number;
} = {}) {
  return {
    closeHttpServer: vi.fn(overrides.closeHttpServer ?? (async () => {})),
    closeDatabase: vi.fn(overrides.closeDatabase ?? (async () => {})),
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
});
