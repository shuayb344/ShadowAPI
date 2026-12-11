import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

import {
  MIGRATION_ADVISORY_LOCK_KEY,
  MIGRATION_EXIT_CODES,
  UNEXPECTED_MIGRATION_ERROR_MESSAGE,
  type MigrationClient,
  type MigrationQueryResult,
  describeMigrationTarget,
  runMigrationEntryPoint,
  runMigrationWithLock,
} from "./migrate.js";

const execFileAsync = promisify(execFile);
const apiRoot = fileURLToPath(new URL("../..", import.meta.url));

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

interface FakeClientOptions {
  connectError?: Error;
  lockResult?: boolean;
  unlockResult?: boolean;
  lockError?: Error;
  unlockError?: Error;
  disconnectError?: Error;
}

class FakeMigrationClient implements MigrationClient {
  readonly queries: RecordedQuery[] = [];
  connectCalls = 0;
  disconnectCalls = 0;

  constructor(private readonly options: FakeClientOptions = {}) {}

  async connect(): Promise<void> {
    this.connectCalls += 1;

    if (this.options.connectError) {
      throw this.options.connectError;
    }
  }

  async query(sql: string, params: unknown[] = []): Promise<MigrationQueryResult> {
    this.queries.push({ sql, params });

    if (sql.includes("pg_try_advisory_lock")) {
      if (this.options.lockError) {
        throw this.options.lockError;
      }

      return { rows: [{ locked: this.options.lockResult ?? true }] };
    }

    if (sql.includes("pg_advisory_unlock")) {
      if (this.options.unlockError) {
        throw this.options.unlockError;
      }

      return { rows: [{ released: this.options.unlockResult ?? true }] };
    }

    throw new Error(`Unexpected query: ${sql}`);
  }

  async disconnect(): Promise<void> {
    this.disconnectCalls += 1;

    if (this.options.disconnectError) {
      throw this.options.disconnectError;
    }
  }

  querySqls(): string[] {
    return this.queries.map((entry) => entry.sql);
  }
}

function collector(): {
  log: (message: string) => void;
  logError: (message: string) => void;
  messages: string[];
  errors: string[];
} {
  const messages: string[] = [];
  const errors: string[] = [];

  return {
    messages,
    errors,
    log: (message: string) => messages.push(message),
    logError: (message: string) => errors.push(message),
  };
}

describe("runMigrationWithLock", () => {
  it("acquires the session advisory lock before applying migrations and releases it after success", async () => {
    const client = new FakeMigrationClient();
    const logger = collector();
    let applied = 0;

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {
        applied += 1;
      },
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.success);
    expect(applied).toBe(1);
    expect(client.querySqls()).toEqual([
      "SELECT pg_try_advisory_lock($1::bigint) AS locked",
      "SELECT pg_advisory_unlock($1::bigint) AS released",
    ]);
    expect(client.queries[0]?.params).toEqual([
      MIGRATION_ADVISORY_LOCK_KEY.toString(),
    ]);
    expect(client.queries[1]?.params).toEqual([
      MIGRATION_ADVISORY_LOCK_KEY.toString(),
    ]);
    expect(logger.messages).toContain("Migration advisory lock acquired.");
    expect(logger.messages).toContain("Migrations applied successfully.");
    expect(logger.errors).toEqual([]);
  });

  it("fails safely without applying migrations when another process holds the lock", async () => {
    const client = new FakeMigrationClient({ lockResult: false });
    const logger = collector();
    let applied = 0;

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {
        applied += 1;
      },
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.lockBusy);
    expect(applied).toBe(0);
    expect(client.querySqls()).toEqual([
      "SELECT pg_try_advisory_lock($1::bigint) AS locked",
    ]);
    expect(logger.errors.join(" ")).toMatch(
      /Another migration process holds the advisory lock\. No migrations were applied\./,
    );
    expect(client.disconnectCalls).toBe(1);
  });

  it("releases the lock and closes the connection when a migration fails", async () => {
    const client = new FakeMigrationClient();
    const logger = collector();

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {
        throw new Error("migration failed");
      },
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(client.querySqls()).toContain(
      "SELECT pg_advisory_unlock($1::bigint) AS released",
    );
    expect(client.disconnectCalls).toBe(1);
    expect(logger.errors.join(" ")).toMatch(/Migration failed \(no error code\)\./);
  });

  it("closes the connection when the lock query itself fails", async () => {
    const client = new FakeMigrationClient({
      lockError: new Error("connection lost"),
    });
    const logger = collector();
    let applied = 0;

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {
        applied += 1;
      },
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(applied).toBe(0);
    expect(client.disconnectCalls).toBe(1);
    expect(client.querySqls()).not.toContain(
      "SELECT pg_advisory_unlock($1::bigint) AS released",
    );
  });

  it("returns failure and closes the connection when the connection cannot be opened", async () => {
    const client = new FakeMigrationClient({
      connectError: new Error("connect ECONNREFUSED"),
    });
    const logger = collector();
    let applied = 0;

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {
        applied += 1;
      },
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(applied).toBe(0);
    expect(client.queries).toEqual([]);
    expect(client.disconnectCalls).toBe(1);
    expect(logger.errors.join(" ")).toMatch(/Migration connection failed/);
  });

  it("returns failure when the lock is not held at release time", async () => {
    const client = new FakeMigrationClient({ unlockResult: false });
    const logger = collector();

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {},
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(client.disconnectCalls).toBe(1);
    expect(logger.errors.join(" ")).toMatch(
      /The migration advisory lock was not held at release time\./,
    );
  });

  it("returns failure when the lock cannot be released, but still closes the connection", async () => {
    const client = new FakeMigrationClient({
      unlockError: new Error("connection lost"),
    });
    const logger = collector();

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {},
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(client.disconnectCalls).toBe(1);
    expect(logger.errors.join(" ")).toMatch(
      /Could not release the migration advisory lock/,
    );
  });

  it("returns failure when the connection cannot be closed", async () => {
    const client = new FakeMigrationClient({
      disconnectError: new Error("socket hang up"),
    });
    const logger = collector();

    const code = await runMigrationWithLock(client, {
      applyMigrations: async () => {},
      log: logger.log,
      logError: logger.logError,
    });

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(logger.errors.join(" ")).toMatch(
      /Could not close the migration connection/,
    );
  });
});

describe("describeMigrationTarget", () => {
  it("shows only the host, port, and database name", () => {
    const target = describeMigrationTarget(
      "postgresql://migration_user:super-secret-password@db.example.com:5433/shadowapi_dev",
    );

    expect(target).toBe("db.example.com:5433/shadowapi_dev");
    expect(target).not.toContain("migration_user");
    expect(target).not.toContain("super-secret-password");
  });

  it("uses the default PostgreSQL port when the URL omits it", () => {
    expect(
      describeMigrationTarget(
        "postgresql://user:secret@127.0.0.1/shadowapi_test",
      ),
    ).toBe("127.0.0.1:5432/shadowapi_test");
  });

  it("does not echo an unparseable URL", () => {
    expect(describeMigrationTarget("not a database url")).toBe(
      "an unparseable database URL",
    );
  });
});

describe("migration CLI process", () => {
  it(
    "propagates a non-zero exit code and never prints the database credentials",
    async () => {
      const unreachableUrl =
        "postgresql://migration_user:super-secret-password@127.0.0.1:1/shadowapi_dev";

      const result = await execFileAsync(
        process.execPath,
        ["--import", "tsx", "src/db/migrate-cli.ts"],
        {
          cwd: apiRoot,
          timeout: 30_000,
          env: {
            ...process.env,
            DATABASE_URL: unreachableUrl,
            DATABASE_CONNECTION_TIMEOUT_MS: "1000",
          },
        },
      ).then(
        (success) => ({ ...success, code: 0 }),
        (error: { code?: number; stdout: string; stderr: string }) => error,
      );

      expect(result.code).toBe(MIGRATION_EXIT_CODES.failure);
      expect(result.stderr).toMatch(/Migration connection failed/);
      expect(result.stderr).not.toContain("super-secret-password");
      expect(result.stderr).not.toContain("migration_user");
      expect(result.stdout).not.toContain("super-secret-password");
      expect(result.stdout).not.toContain("migration_user");
    },
    35_000,
  );
});

describe("runMigrationEntryPoint", () => {
  it("converts an unexpected rejection into exit code 1 with a fixed, credential-free message", async () => {
    const logged: string[] = [];

    const code = await runMigrationEntryPoint(
      async () => {
        throw new Error(
          "connect postgresql://migration_user:super-secret-password@db.example.com:5432/shadowapi_dev failed",
        );
      },
      (message) => logged.push(message),
    );

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
    expect(logged).toEqual([UNEXPECTED_MIGRATION_ERROR_MESSAGE]);
    expect(logged.join(" ")).not.toContain("super-secret-password");
    expect(logged.join(" ")).not.toContain("postgresql://");
    expect(logged.join(" ")).not.toContain("migration_user");
  });

  it("propagates a controlled exit code without logging an error", async () => {
    const logged: string[] = [];

    const code = await runMigrationEntryPoint(
      async () => MIGRATION_EXIT_CODES.lockBusy,
      (message) => logged.push(message),
    );

    expect(code).toBe(MIGRATION_EXIT_CODES.lockBusy);
    expect(logged).toEqual([]);
  });

  it("returns failure when the error logger itself throws", async () => {
    const code = await runMigrationEntryPoint(
      async () => {
        throw new Error("unexpected");
      },
      () => {
        throw new Error("logger failed");
      },
    );

    expect(code).toBe(MIGRATION_EXIT_CODES.failure);
  });
});

describe("CLI entry point", () => {
  it("the npm db:migrate script runs the dedicated entry module that always executes", () => {
    const packageJsonPath = fileURLToPath(
      new URL("../../package.json", import.meta.url),
    );
    const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      scripts?: Record<string, string>;
    };
    const entryPath = fileURLToPath(
      new URL("./migrate-cli.ts", import.meta.url),
    );

    expect(packageJson.scripts?.["db:migrate"]).toContain(
      "src/db/migrate-cli.ts",
    );
    expect(existsSync(entryPath)).toBe(true);
  });

  it(
    "does not exit successfully when the environment is invalid",
    async () => {
      const { DATABASE_URL: _unusedDatabaseUrl, ...envWithoutDatabaseUrl } =
        process.env;

      const result = await execFileAsync(
        process.execPath,
        ["--import", "tsx", "src/db/migrate-cli.ts"],
        {
          cwd: apiRoot,
          timeout: 30_000,
          env: envWithoutDatabaseUrl,
        },
      ).then(
        (success) => ({ ...success, code: 0 }),
        (error: { code?: number; stdout: string; stderr: string }) => error,
      );

      expect(result.code).toBe(MIGRATION_EXIT_CODES.failure);
      expect(result.stderr).toMatch(
        /Migration configuration error: DATABASE_URL is not set/,
      );
      expect(result.stdout).not.toContain("Migrations applied successfully");
    },
    35_000,
  );
});
