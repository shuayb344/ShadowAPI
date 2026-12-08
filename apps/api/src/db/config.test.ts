import { describe, expect, it } from "vitest";

import {
  DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
  DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
  DEFAULT_DATABASE_POOL_MAX,
  DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
  MAX_DATABASE_CONNECTION_TIMEOUT_MS,
  MAX_DATABASE_POOL_MAX,
  MAX_DATABASE_SERVER_TIMEOUT_MS,
  MIN_DATABASE_CONNECTION_TIMEOUT_MS,
  MIN_DATABASE_SERVER_TIMEOUT_MS,
  getDatabaseConfig,
  getDatabaseConnectionTimeoutMs,
  getDatabaseIdleInTransactionTimeoutMs,
  getDatabasePoolMax,
  getDatabaseStatementTimeoutMs,
  getDatabaseUrl,
  getTestDatabaseUrl,
  isRemoteTestDatabaseAllowed,
} from "./config.js";

const localTestUrl = "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_test";
const remoteDatabaseUrl =
  "postgresql://shadowapi:supersecret@db.example.com:5432/shadowapi_dev";

function env(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...overrides };
}

function captureError(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }

  throw new Error("Expected the function to throw");
}

describe("getDatabaseUrl", () => {
  it("returns the configured PostgreSQL URL", () => {
    const url = "postgres://shadowapi:secret@127.0.0.1:5432/shadowapi_dev";

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });

  it("throws when the URL is missing", () => {
    expect(() => getDatabaseUrl(env())).toThrow(/DATABASE_URL is not set/);
  });

  it("throws when the URL is blank", () => {
    expect(() => getDatabaseUrl(env({ DATABASE_URL: "   " }))).toThrow(
      /DATABASE_URL is not set/,
    );
  });

  it("throws when the URL is malformed", () => {
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: "not a database url" })),
    ).toThrow(/must be a valid PostgreSQL URL/);
  });

  it("throws when the protocol is not PostgreSQL", () => {
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: "mysql://host:3306/db" })),
    ).toThrow(/must use the postgres or postgresql protocol/);
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: "http://127.0.0.1:5432/db" })),
    ).toThrow(/must use the postgres or postgresql protocol/);
  });
});

describe("getTestDatabaseUrl", () => {
  it("accepts a local database with a _test suffix", () => {
    expect(getTestDatabaseUrl(env({ TEST_DATABASE_URL: localTestUrl }))).toBe(
      localTestUrl,
    );
  });

  it("accepts localhost and IPv4 loopback hosts", () => {
    for (const host of ["localhost", "127.0.0.1"]) {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_test`;
      expect(getTestDatabaseUrl(env({ TEST_DATABASE_URL: url }))).toBe(url);
    }
  });

  it.each(["[::1]", "[0:0:0:0:0:0:0:1]"])(
    "rejects the IPv6 literal host %s instead of accepting an unconnectable URL",
    (host) => {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_test`;

      expect(() =>
        getTestDatabaseUrl(env({ TEST_DATABASE_URL: url })),
      ).toThrow(/TEST_DATABASE_URL must not use an IPv6 literal host/);
    },
  );

  it("rejects a local database without a _test suffix", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev",
        }),
      ),
    ).toThrow(/must point to a database whose name ends with "_test"/);
  });

  it("rejects a URL with no database path", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: "postgresql://shadowapi:secret@127.0.0.1:5432" }),
      ),
    ).toThrow(/must point to a database whose name ends with "_test"/);
  });

  it("rejects a URL with an empty database path", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: "postgresql://shadowapi:secret@127.0.0.1:5432/" }),
      ),
    ).toThrow(/must point to a database whose name ends with "_test"/);
  });

  it("rejects a URL with no host", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: "postgresql:///shadowapi_test" }),
      ),
    ).toThrow(/must include a host/);
  });

  it("rejects a lookalike hostname that is not a local host", () => {
    for (const host of ["localhost.evil.com", "127.0.0.1.nip.io"]) {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_test`;
      expect(() =>
        getTestDatabaseUrl(env({ TEST_DATABASE_URL: url })),
      ).toThrow(/is not a recognized local host/);
    }
  });

  it("rejects a remote database without explicit permission", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://shadowapi:secret@db.example.com:5432/shadowapi_test",
        }),
      ),
    ).toThrow(/is not a recognized local host/);
  });

  it("accepts a remote database when permission is explicitly granted", () => {
    const url =
      "postgresql://shadowapi:secret@db.example.com:5432/shadowapi_test?sslmode=verify-full";

    expect(
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL: url,
          ALLOW_REMOTE_TEST_DATABASE: "true",
        }),
      ),
    ).toBe(url);
  });

  it("still rejects a remote database when permission is explicitly denied", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://shadowapi:secret@db.example.com:5432/shadowapi_test",
          ALLOW_REMOTE_TEST_DATABASE: "false",
        }),
      ),
    ).toThrow(/is not a recognized local host/);
  });

  it.each(["1", "yes", "TRUE!", "", " true-ish "])(
    "rejects the unexpected permission value %j",
    (value) => {
      expect(() =>
        getTestDatabaseUrl(
          env({
            TEST_DATABASE_URL:
              "postgresql://shadowapi:secret@db.example.com:5432/shadowapi_test",
            ALLOW_REMOTE_TEST_DATABASE: value,
          }),
        ),
      ).toThrow(/ALLOW_REMOTE_TEST_DATABASE must be either "true" or "false"/);
    },
  );

  it("rejects a malformed permission value even for a local database", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL: localTestUrl,
          ALLOW_REMOTE_TEST_DATABASE: "yes",
        }),
      ),
    ).toThrow(/ALLOW_REMOTE_TEST_DATABASE must be either "true" or "false"/);
  });

  it("throws when the test URL is missing", () => {
    expect(() => getTestDatabaseUrl(env())).toThrow(
      /TEST_DATABASE_URL is not set/,
    );
  });

  it("does not fall back to DATABASE_URL", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          DATABASE_URL:
            "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_test",
        }),
      ),
    ).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it("throws when the test URL is malformed", () => {
    expect(() =>
      getTestDatabaseUrl(env({ TEST_DATABASE_URL: "://nope" })),
    ).toThrow(/must be a valid PostgreSQL URL/);
  });

  it("throws when the test URL uses an unsupported protocol", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: "https://127.0.0.1:5432/shadowapi_test" }),
      ),
    ).toThrow(/must use the postgres or postgresql protocol/);
  });
});

describe("isRemoteTestDatabaseAllowed", () => {
  it("defaults to false when unset", () => {
    expect(isRemoteTestDatabaseAllowed(env())).toBe(false);
  });

  it("accepts documented true and false values case-insensitively", () => {
    expect(
      isRemoteTestDatabaseAllowed(env({ ALLOW_REMOTE_TEST_DATABASE: "true" })),
    ).toBe(true);
    expect(
      isRemoteTestDatabaseAllowed(env({ ALLOW_REMOTE_TEST_DATABASE: " TRUE " })),
    ).toBe(true);
    expect(
      isRemoteTestDatabaseAllowed(env({ ALLOW_REMOTE_TEST_DATABASE: "False" })),
    ).toBe(false);
  });

  it.each(["1", "yes", ""])("rejects the value %j", (value) => {
    expect(() =>
      isRemoteTestDatabaseAllowed(env({ ALLOW_REMOTE_TEST_DATABASE: value })),
    ).toThrow(/must be either "true" or "false"/);
  });
});

describe("getDatabaseUrl TLS policy", () => {
  it("accepts a non-local URL with sslmode=verify-full", () => {
    const url = `${remoteDatabaseUrl}?sslmode=verify-full`;

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });

  it("accepts verify-full alongside other query parameters", () => {
    const url = `${remoteDatabaseUrl}?channel_binding=require&sslmode=verify-full`;

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });

  it("rejects a non-local URL without sslmode", () => {
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: remoteDatabaseUrl })),
    ).toThrow(/DATABASE_URL must use sslmode=verify-full/);
  });

  it.each([
    "require",
    "prefer",
    "disable",
    "no-verify",
    "verify-ca",
    "allow",
    "",
  ])("rejects the weaker sslmode %j", (mode) => {
    expect(() =>
      getDatabaseUrl(
        env({ DATABASE_URL: `${remoteDatabaseUrl}?sslmode=${mode}` }),
      ),
    ).toThrow(/DATABASE_URL must use sslmode=verify-full/);
  });

  it("rejects duplicate sslmode parameters", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL: `${remoteDatabaseUrl}?sslmode=verify-full&sslmode=require`,
        }),
      ),
    ).toThrow(/DATABASE_URL must use sslmode=verify-full/);
  });

  it("rejects uselibpqcompat=true", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL: `${remoteDatabaseUrl}?sslmode=verify-full&uselibpqcompat=true`,
        }),
      ),
    ).toThrow(/DATABASE_URL must not enable uselibpqcompat/);
  });

  it("does not expose credentials or the host in TLS errors", () => {
    const error = captureError(() =>
      getDatabaseUrl(env({ DATABASE_URL: remoteDatabaseUrl })),
    );

    expect(error.message).not.toContain("supersecret");
    expect(error.message).not.toContain("db.example.com");
  });

  it("preserves local Docker URLs without TLS", () => {
    for (const host of ["localhost", "127.0.0.1"]) {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_dev`;
      expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
    }
  });

  it("allows weaker sslmode values for local development", () => {
    const url =
      "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev?sslmode=disable";

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });
});

describe("getTestDatabaseUrl TLS policy", () => {
  const remoteTestUrl =
    "postgresql://shadowapi:supersecret@db.example.com:5432/shadowapi_test";

  it("accepts a permitted remote test database with sslmode=verify-full", () => {
    const url = `${remoteTestUrl}?sslmode=verify-full`;

    expect(
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: url, ALLOW_REMOTE_TEST_DATABASE: "true" }),
      ),
    ).toBe(url);
  });

  it("rejects a permitted remote test database without sslmode", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL: remoteTestUrl,
          ALLOW_REMOTE_TEST_DATABASE: "true",
        }),
      ),
    ).toThrow(/TEST_DATABASE_URL must use sslmode=verify-full/);
  });

  it("rejects a permitted remote test database with a weaker sslmode", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL: `${remoteTestUrl}?sslmode=require`,
          ALLOW_REMOTE_TEST_DATABASE: "true",
        }),
      ),
    ).toThrow(/TEST_DATABASE_URL must use sslmode=verify-full/);
  });

  it("does not expose credentials or the host in TLS errors", () => {
    const error = captureError(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL: remoteTestUrl,
          ALLOW_REMOTE_TEST_DATABASE: "true",
        }),
      ),
    );

    expect(error.message).not.toContain("supersecret");
    expect(error.message).not.toContain("db.example.com");
  });

  it("preserves local test databases without TLS", () => {
    expect(getTestDatabaseUrl(env({ TEST_DATABASE_URL: localTestUrl }))).toBe(
      localTestUrl,
    );
  });
});

describe("database URL authority override rejection", () => {
  const localDevUrl =
    "postgresql://shadowapi:supersecret@127.0.0.1:5432/shadowapi_dev";

  it("rejects a host query parameter that would redirect a local URL to a remote host", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL: `${localDevUrl}?host=db.example.com&sslmode=disable`,
        }),
      ),
    ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
  });

  it("rejects a host query parameter on a URL without an authority host", () => {
    expect(() =>
      getDatabaseUrl(
        env({ DATABASE_URL: "postgresql:///shadowapi_dev?host=db.example.com" }),
      ),
    ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
  });

  it("rejects a host query parameter even when sslmode=verify-full is present", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL:
            "postgresql://db.example.com/shadowapi_dev?sslmode=verify-full&host=other.example.com",
        }),
      ),
    ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
  });

  it("rejects duplicate host query parameters", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL: `${localDevUrl}?host=a.example.com&host=b.example.com`,
        }),
      ),
    ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
  });

  it.each(["HOST", "Host", "hOsT"])(
    "rejects the case variant %j of the host query parameter",
    (param) => {
      expect(() =>
        getDatabaseUrl(
          env({ DATABASE_URL: `${localDevUrl}?${param}=db.example.com` }),
        ),
      ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
    },
  );

  it("rejects a percent-encoded host query parameter name", () => {
    expect(() =>
      getDatabaseUrl(
        env({ DATABASE_URL: `${localDevUrl}?%68ost=db.example.com` }),
      ),
    ).toThrow(/DATABASE_URL must not use the "host" query parameter/);
  });

  it.each(["port", "PORT", "Port"])(
    "rejects the %j query parameter",
    (param) => {
      expect(() =>
        getDatabaseUrl(env({ DATABASE_URL: `${localDevUrl}?${param}=6543` })),
      ).toThrow(/DATABASE_URL must not use the "port" query parameter/);
    },
  );

  it("rejects a port query parameter on a remote URL that already uses verify-full", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL:
            "postgresql://db.example.com/shadowapi_dev?sslmode=verify-full&port=6543",
        }),
      ),
    ).toThrow(/DATABASE_URL must not use the "port" query parameter/);
  });

  it("does not expose credentials or hosts in authority override errors", () => {
    const error = captureError(() =>
      getDatabaseUrl(env({ DATABASE_URL: `${localDevUrl}?host=db.example.com` })),
    );

    expect(error.message).not.toContain("supersecret");
    expect(error.message).not.toContain("db.example.com");
    expect(error.message).not.toContain("127.0.0.1");
  });

  it("preserves authority host and port syntax", () => {
    const url =
      "postgresql://shadowapi:secret@db.example.com:5433/shadowapi_dev?sslmode=verify-full";

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });
});

describe("database URL host requirement", () => {
  it("rejects an empty-authority URL instead of trusting PGHOST", () => {
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: "postgresql:///shadowapi_dev" })),
    ).toThrow(/DATABASE_URL must include a host/);
  });

  it("rejects an empty-authority URL even when PGHOST is a local host", () => {
    expect(() =>
      getDatabaseUrl(
        env({
          DATABASE_URL: "postgresql:///shadowapi_dev",
          PGHOST: "localhost",
          PGPORT: "5432",
        }),
      ),
    ).toThrow(/DATABASE_URL must include a host/);
  });

  it("rejects an empty-authority test URL", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: "postgresql:///shadowapi_test" }),
      ),
    ).toThrow(/TEST_DATABASE_URL must include a host/);
  });

  it("ignores PGHOST and PGPORT when the URL has an explicit authority", () => {
    const url = "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev";

    expect(
      getDatabaseUrl(
        env({
          DATABASE_URL: url,
          PGHOST: "db.example.com",
          PGPORT: "6543",
        }),
      ),
    ).toBe(url);
  });
});

describe("database URL IPv6 literal rejection", () => {
  it.each([
    "postgresql://shadowapi:secret@[::1]:5432/shadowapi_dev",
    "postgresql://shadowapi:secret@[0:0:0:0:0:0:0:1]:5432/shadowapi_dev",
    "postgresql://shadowapi:secret@[2001:db8::1]:5432/shadowapi_dev?sslmode=verify-full",
  ])("rejects the IPv6 literal URL %s", (url) => {
    expect(() => getDatabaseUrl(env({ DATABASE_URL: url }))).toThrow(
      /DATABASE_URL must not use an IPv6 literal host; use a hostname or IPv4 address/,
    );
  });

  it("keeps accepting localhost and IPv4 loopback hosts", () => {
    for (const host of ["localhost", "127.0.0.1"]) {
      const url = `postgresql://shadowapi:secret@${host}:5432/shadowapi_dev`;

      expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
    }
  });
});

describe("database URL timeout override rejection", () => {
  const localDevUrl =
    "postgresql://shadowapi:supersecret@127.0.0.1:5432/shadowapi_dev";

  it.each([
    ["statement_timeout", "DATABASE_STATEMENT_TIMEOUT_MS"],
    [
      "idle_in_transaction_session_timeout",
      "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS",
    ],
  ])(
    "rejects %s because it would override the configured timeout",
    (param, envName) => {
      const error = captureError(() =>
        getDatabaseUrl(env({ DATABASE_URL: `${localDevUrl}?${param}=0` })),
      );

      expect(error.message).toContain(
        `must not use the "${param}" query parameter`,
      );
      expect(error.message).toContain(envName);
      expect(error.message).not.toContain("supersecret");
      expect(error.message).not.toContain("127.0.0.1");
    },
  );

  it.each([
    "STATEMENT_TIMEOUT",
    "%73tatement_timeout",
    "Idle_In_Transaction_Session_Timeout",
  ])("rejects the case variant or encoded key %j", (param) => {
    expect(() =>
      getDatabaseUrl(env({ DATABASE_URL: `${localDevUrl}?${param}=0` })),
    ).toThrow(/must not use the/);
  });

  it("rejects a timeout parameter even when its value matches the configuration", () => {
    expect(() =>
      getDatabaseUrl(
        env({ DATABASE_URL: `${localDevUrl}?statement_timeout=15000` }),
      ),
    ).toThrow(/must not use the "statement_timeout" query parameter/);
  });

  it("rejects a timeout parameter in the test URL", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_test?statement_timeout=0",
        }),
      ),
    ).toThrow(
      /TEST_DATABASE_URL must not use the "statement_timeout" query parameter/,
    );
  });

  it("allows parameters that cannot override a validated setting", () => {
    const url = `${localDevUrl}?application_name=shadowapi-worker`;

    expect(getDatabaseUrl(env({ DATABASE_URL: url }))).toBe(url);
  });
});

describe("getTestDatabaseUrl authority override rejection", () => {
  const localTestUrlWithSecret =
    "postgresql://shadowapi:supersecret@127.0.0.1:5432/shadowapi_test";

  it("rejects a host query parameter that would redirect a local test URL", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: `${localTestUrlWithSecret}?host=db.example.com` }),
      ),
    ).toThrow(/TEST_DATABASE_URL must not use the "host" query parameter/);
  });

  it("rejects a host query parameter even when remote test databases are allowed", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({
          TEST_DATABASE_URL:
            "postgresql://db.example.com/shadowapi_test?sslmode=verify-full&host=other.example.com",
          ALLOW_REMOTE_TEST_DATABASE: "true",
        }),
      ),
    ).toThrow(/TEST_DATABASE_URL must not use the "host" query parameter/);
  });

  it("rejects a port query parameter in the test URL", () => {
    expect(() =>
      getTestDatabaseUrl(
        env({ TEST_DATABASE_URL: `${localTestUrlWithSecret}?port=6543` }),
      ),
    ).toThrow(/TEST_DATABASE_URL must not use the "port" query parameter/);
  });

  it("preserves local test URL authority syntax", () => {
    expect(getTestDatabaseUrl(env({ TEST_DATABASE_URL: localTestUrl }))).toBe(
      localTestUrl,
    );
  });
});

describe("database pool and timeout configuration", () => {
  it("returns the approved defaults when unset", () => {
    expect(getDatabaseConnectionTimeoutMs(env())).toBe(
      DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
    );
    expect(getDatabaseStatementTimeoutMs(env())).toBe(
      DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
    );
    expect(getDatabaseIdleInTransactionTimeoutMs(env())).toBe(
      DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    );
    expect(getDatabasePoolMax(env())).toBe(DEFAULT_DATABASE_POOL_MAX);
  });

  it("accepts valid custom values", () => {
    expect(
      getDatabaseConnectionTimeoutMs(
        env({ DATABASE_CONNECTION_TIMEOUT_MS: "2500" }),
      ),
    ).toBe(2500);
    expect(
      getDatabaseStatementTimeoutMs(
        env({ DATABASE_STATEMENT_TIMEOUT_MS: "30000" }),
      ),
    ).toBe(30000);
    expect(
      getDatabaseIdleInTransactionTimeoutMs(
        env({ DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "60000" }),
      ),
    ).toBe(60000);
    expect(getDatabasePoolMax(env({ DATABASE_POOL_MAX: "25" }))).toBe(25);
  });

  it("accepts surrounding whitespace", () => {
    expect(getDatabasePoolMax(env({ DATABASE_POOL_MAX: " 12 " }))).toBe(12);
  });

  it.each(["0", "-1", "-10"])(
    "rejects the out-of-range timeout value %j",
    (value) => {
      expect(() =>
        getDatabaseConnectionTimeoutMs(
          env({ DATABASE_CONNECTION_TIMEOUT_MS: value }),
        ),
      ).toThrow(
        /DATABASE_CONNECTION_TIMEOUT_MS must be an integer between 1000 and 2147483647/,
      );
      expect(() =>
        getDatabaseStatementTimeoutMs(
          env({ DATABASE_STATEMENT_TIMEOUT_MS: value }),
        ),
      ).toThrow(
        /DATABASE_STATEMENT_TIMEOUT_MS must be an integer between 1 and 2147483647/,
      );
      expect(() =>
        getDatabaseIdleInTransactionTimeoutMs(
          env({ DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: value }),
        ),
      ).toThrow(
        /DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS must be an integer between 1 and 2147483647/,
      );
    },
  );

  it.each(["0", "-1", "-10"])(
    "rejects non-positive pool sizes %j",
    (value) => {
      expect(() =>
        getDatabasePoolMax(env({ DATABASE_POOL_MAX: value })),
      ).toThrow(/between 1 and 50/);
    },
  );

  it.each(["1.5", "1e3", "0x10", "abc", "", "  "])(
    "rejects non-integer timeout values %j",
    (value) => {
      expect(() =>
        getDatabaseConnectionTimeoutMs(
          env({ DATABASE_CONNECTION_TIMEOUT_MS: value }),
        ),
      ).toThrow(/DATABASE_CONNECTION_TIMEOUT_MS must be an integer between/);
      expect(() =>
        getDatabaseStatementTimeoutMs(
          env({ DATABASE_STATEMENT_TIMEOUT_MS: value }),
        ),
      ).toThrow(/DATABASE_STATEMENT_TIMEOUT_MS must be an integer between/);
      expect(() =>
        getDatabaseIdleInTransactionTimeoutMs(
          env({ DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: value }),
        ),
      ).toThrow(
        /DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS must be an integer between/,
      );
    },
  );

  it.each(["1.5", "1e3", "0x10", "abc", "", "  "])(
    "rejects non-integer pool sizes %j",
    (value) => {
      expect(() =>
        getDatabasePoolMax(env({ DATABASE_POOL_MAX: value })),
      ).toThrow(/between 1 and 50/);
    },
  );

  it("rejects a pool size above the configured bound", () => {
    expect(() =>
      getDatabasePoolMax(
        env({ DATABASE_POOL_MAX: String(MAX_DATABASE_POOL_MAX + 1) }),
      ),
    ).toThrow(/between 1 and 50/);
  });

  it("documents the bounds derived from Node.js timers and PostgreSQL integers", () => {
    expect(MIN_DATABASE_CONNECTION_TIMEOUT_MS).toBe(1_000);
    expect(MAX_DATABASE_CONNECTION_TIMEOUT_MS).toBe(2_147_483_647);
    expect(MIN_DATABASE_SERVER_TIMEOUT_MS).toBe(1);
    expect(MAX_DATABASE_SERVER_TIMEOUT_MS).toBe(2_147_483_647);
  });

  it("accepts the maximum connection timeout", () => {
    expect(
      getDatabaseConnectionTimeoutMs(
        env({
          DATABASE_CONNECTION_TIMEOUT_MS: String(
            MAX_DATABASE_CONNECTION_TIMEOUT_MS,
          ),
        }),
      ),
    ).toBe(MAX_DATABASE_CONNECTION_TIMEOUT_MS);
  });

  it("rejects one millisecond above the maximum connection timeout", () => {
    expect(() =>
      getDatabaseConnectionTimeoutMs(
        env({
          DATABASE_CONNECTION_TIMEOUT_MS: String(
            MAX_DATABASE_CONNECTION_TIMEOUT_MS + 1,
          ),
        }),
      ),
    ).toThrow(
      /DATABASE_CONNECTION_TIMEOUT_MS must be an integer between 1000 and 2147483647/,
    );
  });

  it("accepts the maximum statement and idle-in-transaction timeouts", () => {
    expect(
      getDatabaseStatementTimeoutMs(
        env({
          DATABASE_STATEMENT_TIMEOUT_MS: String(MAX_DATABASE_SERVER_TIMEOUT_MS),
        }),
      ),
    ).toBe(MAX_DATABASE_SERVER_TIMEOUT_MS);
    expect(
      getDatabaseIdleInTransactionTimeoutMs(
        env({
          DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: String(
            MAX_DATABASE_SERVER_TIMEOUT_MS,
          ),
        }),
      ),
    ).toBe(MAX_DATABASE_SERVER_TIMEOUT_MS);
  });

  it("rejects one millisecond above the maximum statement timeout", () => {
    expect(() =>
      getDatabaseStatementTimeoutMs(
        env({
          DATABASE_STATEMENT_TIMEOUT_MS: String(
            MAX_DATABASE_SERVER_TIMEOUT_MS + 1,
          ),
        }),
      ),
    ).toThrow(
      /DATABASE_STATEMENT_TIMEOUT_MS must be an integer between 1 and 2147483647/,
    );
  });

  it("rejects one millisecond above the maximum idle-in-transaction timeout", () => {
    expect(() =>
      getDatabaseIdleInTransactionTimeoutMs(
        env({
          DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: String(
            MAX_DATABASE_SERVER_TIMEOUT_MS + 1,
          ),
        }),
      ),
    ).toThrow(
      /DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS must be an integer between 1 and 2147483647/,
    );
  });

  it("accepts the one second minimum connection timeout", () => {
    expect(
      getDatabaseConnectionTimeoutMs(
        env({ DATABASE_CONNECTION_TIMEOUT_MS: "1000" }),
      ),
    ).toBe(MIN_DATABASE_CONNECTION_TIMEOUT_MS);
  });

  it.each(["1", "500", "999"])(
    "rejects the sub-second connection timeout %j instead of becoming connect_timeout=0",
    (value) => {
      expect(() =>
        getDatabaseConnectionTimeoutMs(
          env({ DATABASE_CONNECTION_TIMEOUT_MS: value }),
        ),
      ).toThrow(
        /DATABASE_CONNECTION_TIMEOUT_MS must be an integer between 1000 and 2147483647/,
      );
    },
  );

  it("accepts one millisecond for the server-side timeouts", () => {
    expect(
      getDatabaseStatementTimeoutMs(
        env({ DATABASE_STATEMENT_TIMEOUT_MS: "1" }),
      ),
    ).toBe(MIN_DATABASE_SERVER_TIMEOUT_MS);
    expect(
      getDatabaseIdleInTransactionTimeoutMs(
        env({ DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "1" }),
      ),
    ).toBe(MIN_DATABASE_SERVER_TIMEOUT_MS);
  });

  it("rejects a timeout beyond the safe integer range", () => {
    expect(() =>
      getDatabaseConnectionTimeoutMs(
        env({ DATABASE_CONNECTION_TIMEOUT_MS: "9007199254740992" }),
      ),
    ).toThrow(/DATABASE_CONNECTION_TIMEOUT_MS must be an integer between/);
  });
});

describe("getDatabaseConfig", () => {
  it("composes the validated URL and numeric settings", () => {
    const config = getDatabaseConfig(
      env({
        DATABASE_URL: "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev",
        DATABASE_CONNECTION_TIMEOUT_MS: "2000",
        DATABASE_STATEMENT_TIMEOUT_MS: "5000",
        DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: "7000",
        DATABASE_POOL_MAX: "3",
      }),
    );

    expect(config).toEqual({
      url: "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_dev",
      connectionTimeoutMs: 2000,
      statementTimeoutMs: 5000,
      idleInTransactionTimeoutMs: 7000,
      poolMax: 3,
    });
  });

  it("returns the approved numeric defaults", () => {
    const config = getDatabaseConfig(env({ DATABASE_URL: localTestUrl }));

    expect(config.connectionTimeoutMs).toBe(
      DEFAULT_DATABASE_CONNECTION_TIMEOUT_MS,
    );
    expect(config.statementTimeoutMs).toBe(
      DEFAULT_DATABASE_STATEMENT_TIMEOUT_MS,
    );
    expect(config.idleInTransactionTimeoutMs).toBe(
      DEFAULT_DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    );
    expect(config.poolMax).toBe(DEFAULT_DATABASE_POOL_MAX);
  });

  it("validates the URL and numeric settings together", () => {
    expect(() =>
      getDatabaseConfig(env({ DATABASE_URL: remoteDatabaseUrl })),
    ).toThrow(/DATABASE_URL must use sslmode=verify-full/);
  });
});
