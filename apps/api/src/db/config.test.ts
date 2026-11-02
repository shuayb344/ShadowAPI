import { describe, expect, it } from "vitest";

import {
  getDatabaseUrl,
  getTestDatabaseUrl,
  isRemoteTestDatabaseAllowed,
} from "./config.js";

const localTestUrl = "postgresql://shadowapi:secret@127.0.0.1:5432/shadowapi_test";

function env(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...overrides };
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

  it("parses an IPv6 loopback host as local", () => {
    const url = "postgresql://shadowapi:secret@[::1]:5432/shadowapi_test";

    expect(getTestDatabaseUrl(env({ TEST_DATABASE_URL: url }))).toBe(url);
  });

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
      "postgresql://shadowapi:secret@db.example.com:5432/shadowapi_test";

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
