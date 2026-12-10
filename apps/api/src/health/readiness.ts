import type { Pool, PoolClient } from "pg";

import { describeDatabaseError } from "../db/errors.js";
import { getDefaultLogger } from "../logging/logger.js";

/**
 * Fixed deadline for one readiness check. It covers both waiting for a pooled
 * connection and running `SELECT 1`. The value stays below Render's five-second
 * HTTP health-check limit and leaves room for network jitter.
 */
export const DEFAULT_READINESS_TIMEOUT_MS = 2_000;

/** A readiness probe resolves when the database answers and rejects otherwise. */
export type ReadinessProbe = () => Promise<void>;

export interface ReadinessCheckOptions {
  /** Total budget for connection acquisition plus query execution. */
  timeoutMs?: number;
  /** Logs a healthy transition. Defaults to a structured info record. */
  log?: (message: string) => void;
  /**
   * Logs an unhealthy transition. The default implementation writes the
   * structured `readiness_check_failed` record with only
   * `describeDatabaseError(error)`, so no driver message, host, URL, or SQL is
   * written. Callers that supply their own logger must keep the same rule.
   */
  logError?: (message: string, error: unknown) => void;
}

type ReadinessState = "unknown" | "ready" | "unready";

/** Internal marker only; it never reaches an HTTP response. */
class ReadinessTimeoutError extends Error {
  readonly code = "READINESS_TIMEOUT";

  constructor() {
    super("Readiness check exceeded its deadline");
    this.name = "ReadinessTimeoutError";
  }
}

interface Deadline {
  promise: Promise<never>;
  cancel: () => void;
}

function startDeadline(ms: number, onTimeout: () => void): Deadline {
  let timer: NodeJS.Timeout | undefined;

  const promise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new ReadinessTimeoutError());
    }, ms);
    // A pending probe must not hold the process open during shutdown.
    timer.unref();
  });

  return {
    promise,
    cancel: () => {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    },
  };
}

/**
 * Builds a single-flight readiness probe over the existing process-wide pool.
 *
 * The probe acquires one client, runs `SELECT 1`, and releases it. Both phases
 * share the same deadline. A client that arrives after the deadline is released
 * at once without a query, and a connection whose query exceeds the deadline is
 * destroyed with `release(error)` instead of being returned to the pool with
 * work still outstanding.
 */
export function createDatabaseReadinessCheck(
  pool: Pick<Pool, "connect">,
  options: ReadinessCheckOptions = {},
): ReadinessProbe {
  const timeoutMs = options.timeoutMs ?? DEFAULT_READINESS_TIMEOUT_MS;
  const log =
    options.log ??
    ((message: string) =>
      getDefaultLogger().info("readiness_check_passed", { message }));
  const logError =
    options.logError ??
    ((message: string, error: unknown) =>
      getDefaultLogger().error("readiness_check_failed", {
        message,
        // Sanitized description only: never the driver message, host, URL, or SQL.
        databaseError: describeDatabaseError(error),
      }));

  let inFlight: Promise<void> | null = null;
  let state: ReadinessState = "unknown";

  async function runCheck(): Promise<void> {
    const deadlineAt = Date.now() + timeoutMs;
    let client: PoolClient | undefined;
    let released = false;
    let acquiredLate = false;

    const release = (error?: Error) => {
      if (released || client === undefined) {
        return;
      }

      released = true;
      client.release(error);
    };

    // The deadline can win this race. The acquisition handlers then either
    // swallow the late failure or release the late client immediately, so no
    // query runs and no rejection is left unhandled.
    const acquisition = pool.connect().then(
      (acquired) => {
        if (acquiredLate) {
          acquired.release();
          return undefined;
        }

        return acquired;
      },
      (error: unknown) => {
        if (acquiredLate) {
          return undefined;
        }

        throw error;
      },
    );

    const acquisitionDeadline = startDeadline(deadlineAt - Date.now(), () => {
      acquiredLate = true;
    });

    try {
      client = await Promise.race([acquisition, acquisitionDeadline.promise]);
    } finally {
      acquisitionDeadline.cancel();
    }

    if (client === undefined) {
      throw new ReadinessTimeoutError();
    }

    // Acquisition can consume the whole budget. Do not send a query once the
    // deadline has passed; return the clean client and fail the check.
    if (Date.now() >= deadlineAt) {
      release();
      throw new ReadinessTimeoutError();
    }

    const queryDeadline = startDeadline(deadlineAt - Date.now(), () => {});

    try {
      await Promise.race([
        client.query("select 1"),
        queryDeadline.promise,
      ]);
    } catch (error) {
      // `release(error)` destroys the client in pg-pool. On a deadline this
      // closes the socket, so the server does not keep working on a query whose
      // HTTP response is gone. On a real failure it prevents reuse.
      release(error instanceof Error ? error : new Error("Readiness query failed"));
      throw error;
    } finally {
      queryDeadline.cancel();
    }

    release();
  }

  return function checkReadiness(): Promise<void> {
    if (inFlight !== null) {
      return inFlight;
    }

    inFlight = runCheck()
      .then(
        () => {
          if (state !== "ready") {
            state = "ready";
            log("Readiness check passed: database reachable");
          }
        },
        (error: unknown) => {
          if (state !== "unready") {
            state = "unready";
            logError("Readiness check failed: database unavailable", error);
          }

          throw error;
        },
      )
      .finally(() => {
        inFlight = null;
      });

    return inFlight;
  };
}
