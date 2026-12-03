export interface ShutdownDependencies {
  /** Stops accepting connections and resolves once the HTTP server has closed. */
  closeHttpServer: () => Promise<void>;
  /** Optional drain step run after the HTTP server closes and before closing the database. */
  drainPendingWork?: () => Promise<void> | void;
  /** Closes the process-wide PostgreSQL pool. */
  closeDatabase: () => Promise<void>;
  /** Optional background job teardown (e.g. retention scheduler). */
  stopBackgroundJobs?: () => Promise<void> | void;
  /**
   * Last-resort exit used only when the graceful deadline is exceeded, because
   * a stuck connection must not hold a deployment shutdown open indefinitely.
   */
  forceExit: (exitCode: number) => void;
  timeoutMs?: number;
  log?: (message: string) => void;
  logError?: (message: string, error: unknown) => void;
}

export const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Builds an idempotent shutdown function.
 *
 * The first signal performs the shutdown; later signals return the same promise,
 * so the HTTP server and the pool are never closed twice. The pool is attempted
 * even when the HTTP server fails to close, and close failures are logged rather
 * than surfaced as unhandled rejections.
 */
export function createShutdownHandler(
  dependencies: ShutdownDependencies,
): (signal: string) => Promise<void> {
  const {
    closeHttpServer,
    drainPendingWork,
    closeDatabase,
    stopBackgroundJobs,
    forceExit,
    timeoutMs = DEFAULT_SHUTDOWN_TIMEOUT_MS,
    log = () => {},
    logError = () => {},
  } = dependencies;

  let shutdown: Promise<void> | null = null;

  async function runShutdown(signal: string): Promise<void> {
    log(`Received ${signal}; shutting down`);

    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;

    const deadline = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve();
      }, timeoutMs);
    });

    const graceful = (async () => {
      if (stopBackgroundJobs) {
        try {
          await stopBackgroundJobs();
        } catch (error) {
          logError("Failed to stop background jobs cleanly:", error);
        }
      }

      try {
        await closeHttpServer();
      } catch (error) {
        logError("Failed to close the HTTP server cleanly:", error);
      }

      if (drainPendingWork) {
        try {
          await drainPendingWork();
        } catch (error) {
          logError("Failed to drain pending work cleanly:", error);
        }
      }

      try {
        await closeDatabase();
      } catch (error) {
        logError("Failed to close the database pool cleanly:", error);
      }
    })();

    await Promise.race([graceful, deadline]);
    clearTimeout(timer);

    if (timedOut) {
      logError(
        `Shutdown did not finish within ${timeoutMs}ms; forcing exit.`,
        new Error("Shutdown deadline exceeded"),
      );
      forceExit(1);
    }
  }

  return (signal: string) => {
    shutdown ??= runShutdown(signal);
    return shutdown;
  };
}
