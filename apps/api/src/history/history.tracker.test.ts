import { describe, expect, it, vi } from "vitest";

import { createPendingHistoryTracker } from "./history.tracker.js";

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("createPendingHistoryTracker", () => {
  it("tracks a pending write and removes it after settlement", async () => {
    const tracker = createPendingHistoryTracker({ logError: vi.fn() });
    const deferred = createDeferred<string>();

    const tracked = tracker.track(deferred.promise);
    expect(tracker.pendingCount()).toBe(1);

    deferred.resolve("ok");
    await tracked;

    expect(tracker.pendingCount()).toBe(0);
  });

  it("logs a failed write without producing an unhandled rejection", async () => {
    const logError = vi.fn();
    const tracker = createPendingHistoryTracker({ logError });
    const failure = new Error("db insert failed");

    await expect(tracker.track(Promise.reject(failure))).resolves.toBeUndefined();

    expect(tracker.pendingCount()).toBe(0);
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError).toHaveBeenCalledWith(
      "Failed to record request history:",
      failure,
    );
  });

  it("drains a pending write and waits until it settles", async () => {
    const tracker = createPendingHistoryTracker({ logError: vi.fn() });
    const deferred = createDeferred();
    let drainSettled = false;

    void tracker.track(deferred.promise);
    const drainPromise = tracker.drain().then(() => {
      drainSettled = true;
    });

    await Promise.resolve();
    expect(drainSettled).toBe(false);

    deferred.resolve();
    await drainPromise;

    expect(drainSettled).toBe(true);
    expect(tracker.pendingCount()).toBe(0);
  });

  it("drains multiple concurrent writes even when one fails", async () => {
    const logError = vi.fn();
    const tracker = createPendingHistoryTracker({ logError });
    const d1 = createDeferred();
    const d2 = createDeferred();
    const d3 = createDeferred();

    void tracker.track(d1.promise);
    void tracker.track(d2.promise);
    void tracker.track(d3.promise);
    expect(tracker.pendingCount()).toBe(3);

    let drainSettled = false;
    const drainPromise = tracker.drain().then(() => {
      drainSettled = true;
    });

    d1.resolve();
    d2.reject(new Error("boom"));
    await Promise.resolve();
    expect(drainSettled).toBe(false);

    d3.resolve();
    await drainPromise;

    expect(drainSettled).toBe(true);
    expect(tracker.pendingCount()).toBe(0);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("drains new writes started while an earlier drain batch is in flight", async () => {
    const tracker = createPendingHistoryTracker({ logError: vi.fn() });
    const first = createDeferred();
    const second = createDeferred();

    void tracker.track(first.promise);

    let drainSettled = false;
    const drainPromise = tracker.drain().then(() => {
      drainSettled = true;
    });

    // Register a second write while the first is still pending
    void tracker.track(second.promise);
    expect(tracker.pendingCount()).toBe(2);

    first.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(drainSettled).toBe(false);

    second.resolve();
    await drainPromise;

    expect(drainSettled).toBe(true);
    expect(tracker.pendingCount()).toBe(0);
  });
});
