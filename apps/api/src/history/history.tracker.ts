export interface PendingHistoryTrackerOptions {
  logError?: (message: string, error: unknown) => void;
}

export interface PendingHistoryTracker {
  /** Registers an in-flight history write promise and cleans it up on settlement. */
  track: (promise: Promise<unknown>) => Promise<void>;
  /** Waits until all currently pending and newly registered writes have settled. */
  drain: () => Promise<void>;
  /** Returns the number of currently in-flight history writes. */
  pendingCount: () => number;
}

/**
 * Tracks fire-and-forget mock request history writes so graceful shutdown
 * can wait for them to settle before closing the database pool.
 */
export function createPendingHistoryTracker(
  options: PendingHistoryTrackerOptions = {},
): PendingHistoryTracker {
  const logError =
    options.logError ??
    ((message: string, error: unknown) => {
      console.error(message, error instanceof Error ? error.message : error);
    });

  const pending = new Set<Promise<void>>();

  function track(promise: Promise<unknown>): Promise<void> {
    const tracked = Promise.resolve(promise)
      .then(() => undefined)
      .catch((error: unknown) => {
        logError("Failed to record request history:", error);
      })
      .finally(() => {
        pending.delete(tracked);
      });

    pending.add(tracked);
    return tracked;
  }

  async function drain(): Promise<void> {
    while (pending.size > 0) {
      await Promise.allSettled([...pending]);
    }
  }

  return {
    track,
    drain,
    pendingCount: () => pending.size,
  };
}
