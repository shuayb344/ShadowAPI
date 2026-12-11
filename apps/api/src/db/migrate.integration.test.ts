import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { Client } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { getTestDatabaseUrl } from "./config.js";
import {
  MIGRATION_EXIT_CODES,
  type MigrationClient,
  acquireMigrationLock,
  releaseMigrationLock,
  runMigrationWithLock,
} from "./migrate.js";

const execFileAsync = promisify(execFile);
const apiRoot = fileURLToPath(new URL("../..", import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

interface DirectClient {
  client: Client;
  migration: MigrationClient;
}

function createDirectClient(connectionString: string): DirectClient {
  const client = new Client({
    connectionString,
    application_name: "shadowapi-migrate-test",
  });

  return {
    client,
    migration: {
      connect: async () => {
        await client.connect();
      },
      query: (sql: string, params?: unknown[]) => client.query(sql, params),
      disconnect: async () => {
        await client.end();
      },
    },
  };
}

describeWithDatabase("migration advisory lock (PostgreSQL)", () => {
  const clients: DirectClient[] = [];

  function newClient(): DirectClient {
    const direct = createDirectClient(getTestDatabaseUrl());
    clients.push(direct);

    return direct;
  }

  afterAll(async () => {
    await Promise.all(
      clients.map(async (direct) => {
        try {
          await direct.client.end();
        } catch {
          // The test already closed this session.
        }
      }),
    );
  });

  it("allows only one session to hold the lock", async () => {
    const first = newClient();
    const second = newClient();

    await first.client.connect();
    await second.client.connect();

    expect(await acquireMigrationLock(first.migration)).toBe(true);
    expect(await acquireMigrationLock(second.migration)).toBe(false);

    expect(await releaseMigrationLock(first.migration)).toBe(true);
    expect(await acquireMigrationLock(second.migration)).toBe(true);
    expect(await releaseMigrationLock(second.migration)).toBe(true);
  });

  it("releases the lock when the holding session ends", async () => {
    const holder = newClient();
    const contender = newClient();

    await holder.client.connect();
    await contender.client.connect();

    expect(await acquireMigrationLock(holder.migration)).toBe(true);
    expect(await acquireMigrationLock(contender.migration)).toBe(false);

    await holder.client.end();

    expect(await acquireMigrationLock(contender.migration)).toBe(true);
    await releaseMigrationLock(contender.migration);
  });

  it("returns success, releases the lock, and closes the connection on a no-op run", async () => {
    const direct = newClient();
    const verification = newClient();

    const code = await runMigrationWithLock(direct.migration, {
      applyMigrations: async () => {},
      log: () => {},
      logError: () => {},
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.success);

    await verification.client.connect();
    expect(await acquireMigrationLock(verification.migration)).toBe(true);
    await releaseMigrationLock(verification.migration);
  });

  it(
    "exits with the lock-busy code when another migration process holds the lock",
    async () => {
      const holder = newClient();
      await holder.client.connect();
      expect(await acquireMigrationLock(holder.migration)).toBe(true);

      try {
        const result = await execFileAsync(
          process.execPath,
          ["--import", "tsx", "src/db/migrate-cli.ts"],
          {
            cwd: apiRoot,
            timeout: 30_000,
            env: {
              ...process.env,
              DATABASE_URL: getTestDatabaseUrl(),
              DATABASE_CONNECTION_TIMEOUT_MS: "5000",
            },
          },
        ).then(
          (success) => ({ ...success, code: 0 }),
          (error: { code?: number; stdout: string; stderr: string }) => error,
        );

        expect(result.code).toBe(MIGRATION_EXIT_CODES.lockBusy);
        expect(result.stderr).toMatch(/Another migration process holds the advisory lock/);
        expect(result.stdout).not.toContain("Migrations applied successfully");
      } finally {
        await releaseMigrationLock(holder.migration);
      }
    },
    35_000,
  );
});
