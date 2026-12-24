import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, types } from "pg";

import {
  DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
  DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
  type DatabaseConfig,
} from "./config.js";
import { getDefaultLogger } from "../logging/logger.js";
import { describeDatabaseError } from "./errors.js";
import * as schema from "./schema.js";

export type Database = NodePgDatabase<typeof schema>;

/** PostgreSQL OID for the JSONB type. */
const POSTGRES_JSONB_OID = 3802;

// pg's default JSONB parser runs JSON.parse before Drizzle receives the value.
// Drizzle's jsonb column decoder then runs JSON.parse again when the value is a
// string, which corrupts JSON string scalars such as "true" and "42". Return
// the raw JSON text so Drizzle decodes every JSONB value exactly once.
types.setTypeParser(POSTGRES_JSONB_OID, (value) => value);

/** How long an idle pooled connection is kept before it is closed. */
export const DATABASE_IDLE_TIMEOUT_MS = 30_000;

/** Session label shown in `pg_stat_activity` for connections from this API. */
export const DATABASE_APPLICATION_NAME = "shadowapi-api";

/**
 * Pool settings validated by `getDatabaseConfig()` (its `DatabaseConfig` without
 * the URL). The server passes them explicitly so environment overrides apply; the
 * defaults below keep callers that only have a validated URL (the
 * integration-test suites) on the same approved values.
 */
export type DatabasePoolSettings = Omit<DatabaseConfig, "url">;

const DEFAULT_POOL_SETTINGS: DatabasePoolSettings = {
  connectionTimeoutMs: DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
  statementTimeoutMs: DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
  idleInTransactionTimeoutMs: DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  poolMax: DEFAULT_DATABASE_POOL_MAX,
};

export interface DatabaseConnection {
  db: Database;
  pool: Pool;
  close: () => Promise<void>;
}

/**
 * Creates the process-wide PostgreSQL pool, the Drizzle client used for
 * application and authentication queries, and the shutdown hook.
 *
 * The URL must already be validated (`getDatabaseConfig()` / `getTestDatabaseUrl()`),
 * because `pg` lets connection-string parameters override pool options.
 */
export function createDatabaseConnection(
  connectionString: string,
  settings: DatabasePoolSettings = DEFAULT_POOL_SETTINGS,
): DatabaseConnection {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: settings.connectionTimeoutMs,
    statement_timeout: settings.statementTimeoutMs,
    idle_in_transaction_session_timeout: settings.idleInTransactionTimeoutMs,
    max: settings.poolMax,
    idleTimeoutMillis: DATABASE_IDLE_TIMEOUT_MS,
    application_name: DATABASE_APPLICATION_NAME,
  });
  // An idle pooled client can fail independently of any request (server restart,
  // network drop, terminated backend). pg-pool re-emits that error on the pool,
  // and an unhandled `error` event would terminate the process, so log a
  // sanitized structured record and let pg-pool discard the client and open a
  // new one. No process.exit(), no pool.end(), no manual reconnection.
  pool.on("error", (error: unknown) => {
    getDefaultLogger().error("database_pool_idle_client_error", {
      // Code only: the driver message embeds the host, port, and sometimes the
      // failing statement, so it must not reach the log.
      databaseError: describeDatabaseError(error),
    });
  });

  const db = drizzle(pool, { schema });

  return {
    db,
    pool,
    close: async () => {
      await pool.end();
    },
  };
}
