import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDatabaseConnection } from "./client.js";
import { getDatabaseConfig } from "./config.js";

const mocks = vi.hoisted(() => {
  interface CreatedPool {
    config: Record<string, unknown>;
    end: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  }

  const instances: CreatedPool[] = [];

  const Pool = vi.fn(function (
    this: unknown,
    config: Record<string, unknown>,
  ) {
    const end = vi.fn(async () => {});
    const on = vi.fn();
    const instance = { config, end, on };
    instances.push(instance);
    return instance;
  });

  return { instances, Pool };
});

vi.mock("pg", async (importOriginal) => {
  const actual = await importOriginal<typeof import("pg")>();

  return { ...actual, Pool: mocks.Pool };
});

const localDevUrl =
  "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev";

/** Mirrors the startup composition in server.ts: validate first, then pool. */
function startDatabase(env: NodeJS.ProcessEnv) {
  const { url, ...settings } = getDatabaseConfig(env);

  return createDatabaseConnection(url, settings);
}

beforeEach(() => {
  mocks.Pool.mockClear();
  mocks.instances.length = 0;
});

describe("createDatabaseConnection pool configuration", () => {
  it("passes the validated URL and environment overrides to the pool", () => {
    const connection = startDatabase({
      DATABASE_URL: localDevUrl,
      DATABASE_CONNECTION_TIMEOUT_MS: "2500",
      DATABASE_STATEMENT_TIMEOUT_MS: "4000",
      DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "5000",
      DATABASE_POOL_MAX: "7",
    });

    expect(mocks.Pool).toHaveBeenCalledTimes(1);
    expect(mocks.Pool).toHaveBeenCalledWith({
      connectionString: localDevUrl,
      connectionTimeoutMillis: 2500,
      statement_timeout: 4000,
      idle_in_transaction_session_timeout: 5000,
      max: 7,
      idleTimeoutMillis: 30_000,
      application_name: "shadowapi-api",
    });
    expect(connection.pool).toBe(mocks.instances[0]);
  });

  it("applies the approved defaults when no settings are supplied", () => {
    createDatabaseConnection(localDevUrl);

    expect(mocks.Pool).toHaveBeenCalledWith({
      connectionString: localDevUrl,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 15_000,
      idle_in_transaction_session_timeout: 30_000,
      max: 10,
      idleTimeoutMillis: 30_000,
      application_name: "shadowapi-api",
    });
  });

  it("keeps one Drizzle client on the same pool and closes it on shutdown", async () => {
    const connection = createDatabaseConnection(localDevUrl);

    expect(mocks.Pool).toHaveBeenCalledTimes(1);
    expect(typeof connection.db.select).toBe("function");
    expect(typeof connection.db.insert).toBe("function");

    await connection.close();

    expect(mocks.instances[0]?.end).toHaveBeenCalledTimes(1);
  });
});

describe("createDatabaseConnection startup validation", () => {
  const invalidCases: Array<{
    label: string;
    env: NodeJS.ProcessEnv;
    message: RegExp;
  }> = [
    {
      label: "a remote URL without TLS",
      env: { DATABASE_URL: "postgresql://u:p@db.example.com:5432/shadowapi_dev" },
      message: /DATABASE_URL must use sslmode=verify-full/,
    },
    {
      label: "an out-of-range pool size",
      env: { DATABASE_URL: localDevUrl, DATABASE_POOL_MAX: "0" },
      message: /DATABASE_POOL_MAX must be an integer between 1 and 50/,
    },
    {
      label: "a sub-second connection timeout",
      env: { DATABASE_URL: localDevUrl, DATABASE_CONNECTION_TIMEOUT_MS: "500" },
      message: /DATABASE_CONNECTION_TIMEOUT_MS must be an integer between 1000/,
    },
    {
      label: "an IPv6 literal host",
      env: { DATABASE_URL: "postgresql://u:p@[::1]:5432/shadowapi_dev" },
      message: /DATABASE_URL must not use an IPv6 literal host/,
    },
    {
      label: "a statement_timeout override in the URL",
      env: { DATABASE_URL: `${localDevUrl}?statement_timeout=0` },
      message: /must not use the "statement_timeout" query parameter/,
    },
    {
      label: "an idle-in-transaction timeout override in the URL",
      env: {
        DATABASE_URL: `${localDevUrl}?idle_in_transaction_session_timeout=0`,
      },
      message:
        /must not use the "idle_in_transaction_session_timeout" query parameter/,
    },
  ];

  it.each(invalidCases)(
    "fails before constructing a pool for $label",
    ({ env, message }) => {
      expect(() => startDatabase(env)).toThrow(message);
      expect(mocks.Pool).not.toHaveBeenCalled();
    },
  );
});

describe("createDatabaseConnection host resolution", () => {
  it("rejects an empty-authority URL even when PGHOST and PGPORT are set", () => {
    expect(() =>
      startDatabase({
        DATABASE_URL: "postgresql:///shadowapi",
        PGHOST: "db.example.com",
        PGPORT: "6543",
      }),
    ).toThrow(/DATABASE_URL must include a host/);

    expect(mocks.Pool).not.toHaveBeenCalled();
  });

  it("keeps the explicit local authority authoritative when PGHOST is set", () => {
    const connection = startDatabase({
      DATABASE_URL: localDevUrl,
      PGHOST: "db.example.com",
      PGPORT: "6543",
    });

    expect(mocks.Pool).toHaveBeenCalledWith(
      expect.objectContaining({ connectionString: localDevUrl }),
    );
    expect(connection.pool).toBe(mocks.instances[0]);
  });

  it.each(["localhost", "127.0.0.1"])(
    "keeps local Docker development working for %s",
    (host) => {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_dev`;

      startDatabase({ DATABASE_URL: url });

      expect(mocks.Pool).toHaveBeenCalledWith(
        expect.objectContaining({ connectionString: url }),
      );
    },
  );
});
