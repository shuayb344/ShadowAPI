import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Client } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { getTestDatabaseUrl } from "./config.js";
import {
  MIGRATION_EXIT_CODES,
  runMigrationCli,
} from "./migrate.js";

const apiRoot = fileURLToPath(new URL("../..", import.meta.url));
const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

interface IsolatedDatabase {
  name: string;
  url: string;
}

interface RunnerProcess {
  child: ChildProcess;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
  output: { stdout: string; stderr: string };
}

const cleanupDatabases: string[] = [];
const cleanupFolders: string[] = [];

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

async function createIsolatedDatabase(): Promise<IsolatedDatabase> {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const name = `shadowapi_migr_${suffix}_test`;
  const maintenance = new Client({ connectionString: getTestDatabaseUrl() });

  await maintenance.connect();

  try {
    await maintenance.query(`CREATE DATABASE ${quoteIdentifier(name)}`);
  } finally {
    await maintenance.end();
  }

  const url = new URL(getTestDatabaseUrl());
  url.pathname = `/${name}`;

  return { name, url: url.toString() };
}

async function dropIsolatedDatabase(name: string): Promise<void> {
  const maintenance = new Client({ connectionString: getTestDatabaseUrl() });

  await maintenance.connect();

  try {
    await maintenance.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()",
      [name],
    );
    await maintenance.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(name)}`);
  } finally {
    await maintenance.end();
  }
}

/**
 * Writes a temporary Drizzle migration folder. The journal and one reviewed SQL
 * file are the minimum the migrator reads; nothing is written inside the
 * repository.
 */
async function createMigrationsFolder(
  tag: string,
  sql: string,
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "shadowapi-migrations-"));
  cleanupFolders.push(folder);

  await mkdir(join(folder, "meta"), { recursive: true });
  await writeFile(
    join(folder, "meta", "_journal.json"),
    JSON.stringify(
      {
        version: "7",
        dialect: "postgresql",
        entries: [
          {
            idx: 0,
            version: "7",
            when: Date.now(),
            tag: `0000_${tag}`,
            breakpoints: true,
          },
        ],
      },
      null,
      2,
    ),
  );
  await writeFile(join(folder, `0000_${tag}.sql`), sql);

  return folder;
}

async function waitForCondition(
  check: () => Promise<boolean>,
  timeoutMs = 20_000,
  intervalMs = 100,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    if (await check()) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error("Timed out waiting for the expected migration state");
}

async function waitForValue<T>(
  read: () => Promise<T | undefined>,
  timeoutMs = 20_000,
  intervalMs = 50,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await read();

    if (value !== undefined) {
      return value;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  throw new Error("Timed out waiting for the expected migration value");
}

async function advisoryLockCount(client: Client): Promise<number> {
  const result = await client.query(
    `select count(*)::int as count
       from pg_locks
      where locktype = 'advisory'
        and granted
        and database = (select oid from pg_database where datname = current_database())`,
  );

  return (result.rows[0]?.count as number | undefined) ?? -1;
}

async function tableExists(
  client: Client,
  schema: string,
  table: string,
): Promise<boolean> {
  const result = await client.query("select to_regclass($1) as name", [
    `${schema}.${table}`,
  ]);

  return result.rows[0]?.["name"] !== null && result.rows[0]?.["name"] !== undefined;
}

/**
 * Starts a child that calls the real `runMigrationCli` with a temporary
 * migration folder. The child installs the same SIGINT/SIGTERM handlers as the
 * CLI entry, so signal behavior is tested on a real process.
 */
async function spawnRunner(
  databaseUrl: string,
  migrationsFolder: string,
): Promise<RunnerProcess> {
  const wrapperDir = await mkdtemp(join(tmpdir(), "shadowapi-migrate-child-"));
  cleanupFolders.push(wrapperDir);

  const wrapperPath = join(wrapperDir, "run.mjs");
  const moduleUrl = pathToFileURL(
    fileURLToPath(new URL("./migrate.ts", import.meta.url)),
  ).href;

  await writeFile(
    wrapperPath,
    [
      `import { runMigrationCli } from ${JSON.stringify(moduleUrl)};`,
      "const exitCode = await runMigrationCli(process.env, {",
      "  migrationsFolder: process.env.MIGRATION_TEST_FOLDER,",
      "});",
      "process.exitCode = exitCode;",
      "",
    ].join("\n"),
  );

  const child = spawn(process.execPath, ["--import", "tsx", wrapperPath], {
    cwd: apiRoot,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
      DATABASE_CONNECTION_TIMEOUT_MS: "5000",
      MIGRATION_TEST_FOLDER: migrationsFolder,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const output = { stdout: "", stderr: "" };
  child.stdout?.on("data", (chunk: Buffer) => {
    output.stdout += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    output.stderr += chunk.toString();
  });

  const exited = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
  }>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("The migration child process did not exit in time"));
    }, 25_000);

    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

  return { child, exited, output };
}

afterEach(async () => {
  for (const name of cleanupDatabases.splice(0)) {
    await dropIsolatedDatabase(name).catch(() => {
      // A leftover test database does not change the test result.
    });
  }

  for (const folder of cleanupFolders.splice(0)) {
    await rm(folder, { recursive: true, force: true }).catch(() => {
      // Temporary files outside the repository are best-effort cleanup.
    });
  }
});

describeWithDatabase("migration session and recovery (PostgreSQL)", () => {
  it(
    "runs the migration on the same backend session that holds the advisory lock",
    async () => {
      const database = await createIsolatedDatabase();
      cleanupDatabases.push(database.name);

      const migrationsFolder = await createMigrationsFolder(
        "session",
        [
          "CREATE TABLE session_probe (backend_pid integer NOT NULL);",
          "INSERT INTO session_probe (backend_pid) VALUES (pg_backend_pid());",
          "SELECT pg_sleep(3);",
          "",
        ].join("\n"),
      );

      const observer = new Client({ connectionString: database.url });
      await observer.connect();

      try {
        const running = runMigrationCli(
          {
            DATABASE_URL: database.url,
            DATABASE_CONNECTION_TIMEOUT_MS: "5000",
          },
          { migrationsFolder },
        );

        const lockPid = await waitForValue(async () => {
          const result = await observer.query(
            `select a.pid::int as pid
               from pg_locks l
               join pg_stat_activity a on a.pid = l.pid
              where l.locktype = 'advisory'
                and l.granted
                and a.datname = current_database()
                and a.application_name = 'shadowapi-migrate'
              limit 1`,
          );

          return result.rows[0]?.["pid"] as number | undefined;
        });

        expect(await running).toBe(MIGRATION_EXIT_CODES.success);

        const probe = await observer.query(
          "select backend_pid::int as pid from session_probe limit 1",
        );
        const migrationPid = probe.rows[0]?.["pid"] as number | undefined;

        expect(migrationPid).toBeDefined();
        expect(lockPid).toBe(migrationPid);
      } finally {
        await observer.end().catch(() => {});
      }
    },
    45_000,
  );

  it.each([
    { signal: "SIGINT" as const, expectedCode: MIGRATION_EXIT_CODES.interrupted },
    { signal: "SIGTERM" as const, expectedCode: MIGRATION_EXIT_CODES.terminated },
  ])(
    "stops the migration, releases the lock, and exits with $expectedCode on $signal",
    async ({ signal, expectedCode }) => {
      const database = await createIsolatedDatabase();
      cleanupDatabases.push(database.name);

      const migrationsFolder = await createMigrationsFolder(
        "signal",
        ["CREATE TABLE signal_probe (id integer);", "SELECT pg_sleep(30);", ""].join(
          "\n",
        ),
      );

      const runner = await spawnRunner(database.url, migrationsFolder);
      const observer = new Client({ connectionString: database.url });
      await observer.connect();

      try {
        await waitForCondition(async () => {
          const result = await observer.query(
            `select count(*)::int as count
               from pg_stat_activity
              where datname = current_database()
                and application_name = 'shadowapi-migrate'
                and state = 'active'
                and query ilike '%pg_sleep%'`,
          );

          return (result.rows[0]?.["count"] as number | undefined) === 1;
        });

        expect(await advisoryLockCount(observer)).toBe(1);

        runner.child.kill(signal);

        const exit = await runner.exited;

        expect(exit.signal).toBeNull();
        expect(exit.code).toBe(expectedCode);
        expect(runner.output.stdout).not.toContain(
          "Migrations applied successfully",
        );
        expect(runner.output.stderr).toContain(`Received ${signal}`);

        await waitForCondition(
          async () => (await advisoryLockCount(observer)) === 0,
        );

        expect(await tableExists(observer, "public", "signal_probe")).toBe(
          false,
        );
      } finally {
        await observer.end().catch(() => {});

        if (runner.child.exitCode === null && runner.child.signalCode === null) {
          runner.child.kill("SIGKILL");
        }
      }
    },
    45_000,
  );
});
