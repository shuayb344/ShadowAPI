import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

import {
  getDatabaseConnectionTimeoutMs,
  getDatabaseUrl,
} from "./config.js";
import { describeDatabaseError } from "./errors.js";

/**
 * Session-level advisory lock key shared by every migration process.
 *
 * The value is arbitrary but must never change: two processes that use
 * different keys would both think they own the migration lock. It is unrelated
 * to the history-retention advisory lock.
 */
export const MIGRATION_ADVISORY_LOCK_KEY = 760120260101n;

/** Session label shown in `pg_stat_activity` for migration connections. */
export const MIGRATION_APPLICATION_NAME = "shadowapi-migrate";

/** Process exit codes returned by the migration runner. */
export const MIGRATION_EXIT_CODES = {
  success: 0,
  failure: 1,
  lockBusy: 2,
  interrupted: 130,
  terminated: 143,
} as const;

export type MigrationExitCode =
  (typeof MIGRATION_EXIT_CODES)[keyof typeof MIGRATION_EXIT_CODES];

export interface MigrationQueryResult {
  rows: Array<Record<string, unknown>>;
}

/**
 * The small part of a `pg` client the runner needs. Keeping it narrow lets the
 * unit tests use a fake client and keeps the lock protocol independent of the
 * connection implementation.
 */
export interface MigrationClient {
  connect(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<MigrationQueryResult>;
  disconnect(): Promise<void>;
}

export interface MigrationRunOptions {
  /** Applies the reviewed Drizzle migrations. */
  applyMigrations: () => Promise<void>;
  log?: (message: string) => void;
  logError?: (message: string) => void;
}

/**
 * Path of the reviewed SQL migrations, relative to this module. The same
 * relative path works from `src/db` (tsx) and from `dist/db` (compiled build).
 */
export function resolveMigrationsFolder(): string {
  return fileURLToPath(new URL("../../drizzle", import.meta.url));
}

/**
 * Describes the migration target without credentials: host, port, and database
 * name only. The user name and password are never part of the output.
 */
export function describeMigrationTarget(databaseUrl: string): string {
  let url: URL;

  try {
    url = new URL(databaseUrl);
  } catch {
    return "an unparseable database URL";
  }

  const port = url.port === "" ? "5432" : url.port;
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));

  if (database === "") {
    return `${url.hostname}:${port}`;
  }

  return `${url.hostname}:${port}/${database}`;
}

/**
 * Acquires the session-level advisory lock without waiting. Returns `false` when
 * another session already holds it, so the caller can fail fast instead of
 * queueing behind a migration it cannot see.
 */
export async function acquireMigrationLock(
  client: MigrationClient,
): Promise<boolean> {
  const result = await client.query(
    "SELECT pg_try_advisory_lock($1::bigint) AS locked",
    [MIGRATION_ADVISORY_LOCK_KEY.toString()],
  );

  return result.rows[0]?.["locked"] === true;
}

/**
 * Releases the advisory lock held by this session. Returns `false` when the
 * session did not hold it. The lock is also released when the session ends.
 */
export async function releaseMigrationLock(
  client: MigrationClient,
): Promise<boolean> {
  const result = await client.query(
    "SELECT pg_advisory_unlock($1::bigint) AS released",
    [MIGRATION_ADVISORY_LOCK_KEY.toString()],
  );

  return result.rows[0]?.["released"] === true;
}

/**
 * Runs the migration with the advisory lock held, then always releases the lock
 * and closes the connection. A lock held by another process is reported as
 * `lockBusy` and no migration runs.
 */
export async function runMigrationWithLock(
  client: MigrationClient,
  options: MigrationRunOptions,
): Promise<MigrationExitCode> {
  const log = options.log ?? ((message: string) => console.log(message));
  const logError =
    options.logError ?? ((message: string) => console.error(message));

  try {
    await client.connect();
  } catch (error) {
    logError(
      `Migration connection failed (${describeDatabaseError(error)}).`,
    );
    await closeQuietly(client, logError);

    return MIGRATION_EXIT_CODES.failure;
  }

  let lockHeld = false;
  let exitCode: MigrationExitCode = MIGRATION_EXIT_CODES.success;

  try {
    lockHeld = await acquireMigrationLock(client);

    if (!lockHeld) {
      logError(
        "Another migration process holds the advisory lock. No migrations were applied.",
      );
      exitCode = MIGRATION_EXIT_CODES.lockBusy;
    } else {
      log("Migration advisory lock acquired.");

      try {
        await options.applyMigrations();
        log("Migrations applied successfully.");
      } catch (error) {
        logError(`Migration failed (${describeDatabaseError(error)}).`);
        exitCode = MIGRATION_EXIT_CODES.failure;
      }
    }
  } catch (error) {
    logError(
      `Could not acquire the migration advisory lock (${describeDatabaseError(error)}).`,
    );
    exitCode = MIGRATION_EXIT_CODES.failure;
  } finally {
    if (lockHeld) {
      try {
        const released = await releaseMigrationLock(client);

        if (!released && exitCode === MIGRATION_EXIT_CODES.success) {
          logError("The migration advisory lock was not held at release time.");
          exitCode = MIGRATION_EXIT_CODES.failure;
        }
      } catch (error) {
        logError(
          `Could not release the migration advisory lock (${describeDatabaseError(error)}).`,
        );

        if (exitCode === MIGRATION_EXIT_CODES.success) {
          exitCode = MIGRATION_EXIT_CODES.failure;
        }
      }
    }

    try {
      await client.disconnect();
    } catch (error) {
      logError(
        `Could not close the migration connection (${describeDatabaseError(error)}).`,
      );

      if (exitCode === MIGRATION_EXIT_CODES.success) {
        exitCode = MIGRATION_EXIT_CODES.failure;
      }
    }
  }

  return exitCode;
}

/**
 * Adapts a `pg` client to the runner's narrow interface. The client is a single
 * direct session, never a pool, so its session advisory lock lives exactly as
 * long as the migration process needs it.
 */
function createPgMigrationClient(client: Client): MigrationClient {
  return {
    connect: async () => {
      await client.connect();
    },
    query: (sql: string, params?: unknown[]) =>
      client.query(sql, params as unknown[] | undefined),
    disconnect: async () => {
      await client.end();
    },
  };
}

async function closeQuietly(
  client: MigrationClient,
  logError: (message: string) => void,
): Promise<void> {
  try {
    await client.disconnect();
  } catch (error) {
    logError(
      `Could not close the migration connection (${describeDatabaseError(error)}).`,
    );
  }
}

/**
 * CLI entry: validates the environment, connects directly (no pool), and runs
 * the migrations under the advisory lock.
 *
 * The connection deliberately sets no `statement_timeout` or
 * `idle_in_transaction_session_timeout`; both defaults would abort a long but
 * legitimate migration. Only the connection deadline is bounded.
 */
export interface MigrationCliOptions {
  /**
   * Overrides the reviewed migration folder. Normal runs use the repository
   * folder; tests use a temporary folder to control the migration work.
   */
  migrationsFolder?: string;
}

/**
 * Exit code of a received termination signal. A signal must win over the exit
 * code that the interrupted migration would otherwise produce.
 */
let interruptedExitCode: MigrationExitCode | null = null;

export async function runMigrationCli(
  env: NodeJS.ProcessEnv = process.env,
  options: MigrationCliOptions = {},
): Promise<MigrationExitCode> {
  interruptedExitCode = null;

  let databaseUrl: string;
  let connectionTimeoutMs: number;

  try {
    databaseUrl = getDatabaseUrl(env);
    connectionTimeoutMs = getDatabaseConnectionTimeoutMs(env);
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown error";
    console.error(`Migration configuration error: ${message}`);

    return MIGRATION_EXIT_CODES.failure;
  }

  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: connectionTimeoutMs,
    application_name: MIGRATION_APPLICATION_NAME,
  });
  // A lost or deliberately terminated session emits `error` on the client.
  // Without a listener Node would crash and print the raw driver message.
  // The failure reaches the caller through the query and migration paths.
  client.on("error", () => {});

  const migrationsFolder =
    options.migrationsFolder ?? resolveMigrationsFolder();

  const onInterrupt = createSignalHandler(
    client,
    databaseUrl,
    "SIGINT",
    MIGRATION_EXIT_CODES.interrupted,
  );
  const onTerminate = createSignalHandler(
    client,
    databaseUrl,
    "SIGTERM",
    MIGRATION_EXIT_CODES.terminated,
  );
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onTerminate);

  console.log(
    `Applying migrations to ${describeMigrationTarget(databaseUrl)} from ${migrationsFolder}.`,
  );

  try {
    const exitCode = await runMigrationWithLock(
      createPgMigrationClient(client),
      {
        applyMigrations: async () => {
          const db = drizzle(client);
          await migrate(db, { migrationsFolder });
        },
      },
    );

    return interruptedExitCode ?? exitCode;
  } finally {
    process.removeListener("SIGINT", onInterrupt);
    process.removeListener("SIGTERM", onTerminate);
  }
}

/**
 * Handles a termination signal. A client that disconnects while a statement is
 * running does not stop the server-side statement promptly: PostgreSQL keeps
 * executing it and keeps the session, its transaction, and its advisory lock
 * alive. The backend session is therefore terminated from a second connection
 * before the process exits. A short deadline prevents a stuck socket from
 * keeping the process alive.
 */
function createSignalHandler(
  client: Client,
  databaseUrl: string,
  signal: NodeJS.Signals,
  exitCode: MigrationExitCode,
): () => void {
  return () => {
    // Set before any asynchronous cleanup: the interrupted migration fails at
    // once, and its failure must not become the process exit code.
    interruptedExitCode = exitCode;
    process.exitCode = exitCode;

    console.error(`Received ${signal}; closing the migration connection.`);

    const forceExit = setTimeout(() => process.exit(exitCode), 5_000);
    forceExit.unref();

    void (async () => {
      await terminateBackendSession(client, databaseUrl);
      await client.end().catch(() => {});
      // Cleanup is finished, so the deadline is no longer needed.
      clearTimeout(forceExit);
      process.exit(exitCode);
    })();
  };
}

/**
 * `pg` sets the backend process ID on the client at runtime but does not declare
 * it in its type definitions. The pinned 8.23.0 version always sets it after a
 * successful startup message.
 */
function getBackendProcessId(client: Client): number | undefined {
  const candidate = (client as unknown as { processID?: unknown }).processID;

  return typeof candidate === "number" ? candidate : undefined;
}

/**
 * Stops the migration backend session so the running migration is rolled back
 * and the advisory lock is released at once. This is best effort: if the
 * terminate connection fails, the disconnect and the force-exit deadline still
 * end the process.
 */
async function terminateBackendSession(
  client: Client,
  databaseUrl: string,
): Promise<void> {
  const backendPid = getBackendProcessId(client);

  if (backendPid === undefined) {
    return;
  }

  const canceller = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 2_000,
    application_name: "shadowapi-migrate-cancel",
  });
  // A lost terminate connection must not raise an unhandled `error` event while
  // the process is shutting down; its failure is already best effort.
  canceller.on("error", () => {});

  try {
    await canceller.connect();
    await canceller.query("SELECT pg_terminate_backend($1)", [backendPid]);
  } catch {
    // Best effort; the force-exit deadline still ends the process.
  } finally {
    await canceller.end().catch(() => {});
  }
}

/** Message used for a failure that has no safe detail to print. */
export const UNEXPECTED_MIGRATION_ERROR_MESSAGE =
  "Migration failed with an unexpected error.";

/**
 * Runs the CLI function and converts any unexpected rejection into exit code
 * `1` with a fixed message. The thrown error is deliberately not printed: a
 * driver or configuration message can contain a host, connection string, or
 * credential. Logging failures cannot make this function reject.
 */
export async function runMigrationEntryPoint(
  run: () => Promise<MigrationExitCode> = runMigrationCli,
  logError: (message: string) => void = (message) => console.error(message),
): Promise<MigrationExitCode> {
  try {
    return await run();
  } catch {
    try {
      logError(UNEXPECTED_MIGRATION_ERROR_MESSAGE);
    } catch {
      // A failing logger must not turn a controlled failure into a rejection.
    }

    return MIGRATION_EXIT_CODES.failure;
  }
}
