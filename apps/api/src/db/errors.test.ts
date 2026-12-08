import { describe, expect, it } from "vitest";

import {
  describeDatabaseError,
  isDatabaseUnavailableError,
} from "./errors.js";

function nodeError(code: string, message: string): Error {
  return Object.assign(new Error(message), {
    code,
    errno: -111,
    syscall: "connect",
    address: "10.0.0.5",
    port: 5432,
  });
}

function postgresError(code: string, message = "server message"): Error {
  return Object.assign(new Error(message), {
    name: "error",
    severity: "ERROR",
    code,
  });
}

describe("isDatabaseUnavailableError", () => {
  it.each([
    ["ECONNREFUSED", "connect ECONNREFUSED 10.0.0.5:5432"],
    ["ECONNRESET", "read ECONNRESET"],
    ["ETIMEDOUT", "connect ETIMEDOUT 10.0.0.5:5432"],
    ["ENOTFOUND", "getaddrinfo ENOTFOUND db.internal"],
    ["EAI_AGAIN", "getaddrinfo EAI_AGAIN db.internal"],
    ["EPIPE", "write EPIPE"],
  ])("treats the Node.js connection error %s as unavailable", (code, message) => {
    expect(isDatabaseUnavailableError(nodeError(code, message))).toBe(true);
  });

  it.each([
    ["08000", "connection_exception"],
    ["08003", "connection_does_not_exist"],
    ["08006", "connection_failure"],
    ["08P01", "protocol_violation"],
    ["57P01", "admin_shutdown"],
    ["57P02", "crash_shutdown"],
    ["57P03", "cannot_connect_now"],
    ["53300", "too_many_connections"],
  ])("treats the PostgreSQL SQLSTATE %s (%s) as unavailable", (code) => {
    expect(isDatabaseUnavailableError(postgresError(code))).toBe(true);
  });

  it.each([
    "timeout expired",
    "Connection terminated",
    "Connection terminated unexpectedly",
  ])("treats pg's codeless %j error as unavailable", (message) => {
    expect(isDatabaseUnavailableError(new Error(message))).toBe(true);
  });

  it("treats the measured pg-pool connection-timeout wrapper as unavailable", () => {
    // Measured from pg 8.23.0 / pg-pool 3.14.0: the pool rejects a waiting query
    // with this wrapper and keeps the client-level error as `cause`.
    const error = new Error("Connection terminated due to connection timeout", {
      cause: new Error("Connection terminated unexpectedly"),
    });

    expect(isDatabaseUnavailableError(error)).toBe(true);
  });

  it("treats the measured dual-stack AggregateError as unavailable", () => {
    // Measured from Node 22 with `localhost` resolving to ::1 and 127.0.0.1 while
    // nothing listens: the aggregate carries the code, the nested errors carry
    // errno/syscall.
    const error = new AggregateError(
      [
        Object.assign(new Error("connect ECONNREFUSED ::1:59999"), {
          code: "ECONNREFUSED",
          errno: -111,
          syscall: "connect",
        }),
        Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:59999"), {
          code: "ECONNREFUSED",
          errno: -111,
          syscall: "connect",
        }),
      ],
      "",
    );
    Object.assign(error, { code: "ECONNREFUSED" });

    expect(isDatabaseUnavailableError(error)).toBe(true);
  });

  it("treats a mixed-family AggregateError of socket failures as unavailable", () => {
    const error = new AggregateError(
      [
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
          errno: -111,
          syscall: "connect",
        }),
        Object.assign(new Error("connect ETIMEDOUT"), {
          code: "ETIMEDOUT",
          errno: -110,
          syscall: "connect",
        }),
      ],
      "",
    );
    Object.assign(error, { code: "ETIMEDOUT" });

    expect(isDatabaseUnavailableError(error)).toBe(true);
  });

  it("does not classify an AggregateError with a non-socket nested error", () => {
    const error = new AggregateError(
      [
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
          errno: -111,
          syscall: "connect",
        }),
        new Error("boom"),
      ],
      "",
    );
    Object.assign(error, { code: "ECONNREFUSED" });

    expect(isDatabaseUnavailableError(error)).toBe(false);
  });

  it("does not classify an AggregateError whose nested errors lack socket details", () => {
    const error = new AggregateError(
      [Object.assign(new Error("nope"), { code: "ECONNREFUSED" })],
      "",
    );
    Object.assign(error, { code: "ECONNREFUSED" });

    expect(isDatabaseUnavailableError(error)).toBe(false);
  });

  it("does not classify an AggregateError from an unrelated top-level code", () => {
    const error = new AggregateError(
      [
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
          errno: -111,
          syscall: "connect",
        }),
      ],
      "",
    );
    Object.assign(error, { code: "ERR_SOMETHING_ELSE" });

    expect(isDatabaseUnavailableError(error)).toBe(false);
  });

  it("does not classify an empty AggregateError", () => {
    expect(isDatabaseUnavailableError(new AggregateError([], ""))).toBe(false);
  });

  it.each([
    ["23505", "duplicate key value violates unique constraint"],
    ["23503", "insert or update violates foreign key constraint"],
    ["42601", "syntax error at or near \"selct\""],
    ["42P01", "relation does not exist"],
    ["57014", "canceling statement due to statement timeout"],
    ["40001", "could not serialize access due to concurrent update"],
    ["22012", "division by zero"],
    ["25006", "cannot execute INSERT in a read-only transaction"],
  ])("does not treat SQLSTATE %s as a connection failure", (code) => {
    expect(isDatabaseUnavailableError(postgresError(code))).toBe(false);
  });

  it("does not treat unrelated errors as connection failures", () => {
    expect(isDatabaseUnavailableError(new Error("boom"))).toBe(false);
    expect(isDatabaseUnavailableError(new SyntaxError("Unexpected token"))).toBe(
      false,
    );
    expect(isDatabaseUnavailableError(new Error(""))).toBe(false);
  });

  it("does not classify non-Error values", () => {
    expect(isDatabaseUnavailableError(undefined)).toBe(false);
    expect(isDatabaseUnavailableError(null)).toBe(false);
    expect(isDatabaseUnavailableError("ECONNREFUSED")).toBe(false);
    expect(isDatabaseUnavailableError({ code: "ECONNREFUSED" })).toBe(false);
    expect(isDatabaseUnavailableError({ message: "timeout expired" })).toBe(
      false,
    );
  });

  it("does not classify an application error that reuses a connection code", () => {
    const applicationError = Object.assign(new Error("upload failed"), {
      code: "ECONNREFUSED",
    });

    expect(isDatabaseUnavailableError(applicationError)).toBe(false);
  });

  it("does not classify a network code without socket details", () => {
    const applicationError = Object.assign(new Error("write EPIPE"), {
      code: "EPIPE",
    });

    expect(isDatabaseUnavailableError(applicationError)).toBe(false);
  });

  it("does not classify an application error that reuses a SQLSTATE-like code", () => {
    const applicationError = Object.assign(new Error("upload failed"), {
      code: "08006",
    });

    expect(isDatabaseUnavailableError(applicationError)).toBe(false);
  });

  it("does not classify a coded error by its message alone", () => {
    const codedError = Object.assign(new Error("timeout expired"), {
      code: "MY_APP_TIMEOUT",
    });

    expect(isDatabaseUnavailableError(codedError)).toBe(false);
  });
});

describe("describeDatabaseError", () => {
  it("reports only the code, never the driver message", () => {
    const error = Object.assign(
      new Error(
        "connect ECONNREFUSED 10.0.0.5:5432 for postgresql://user:secret@10.0.0.5:5432/shadowapi_dev",
      ),
      { code: "ECONNREFUSED", address: "10.0.0.5", port: 5432 },
    );

    const description = describeDatabaseError(error);

    expect(description).toBe("code ECONNREFUSED");
    expect(description).not.toContain("10.0.0.5");
    expect(description).not.toContain("5432");
    expect(description).not.toContain("postgresql://");
    expect(description).not.toContain("secret");
  });

  it("reports a missing code without echoing the message", () => {
    expect(describeDatabaseError(new Error("timeout expired"))).toBe(
      "no error code",
    );
  });

  it("does not echo an unexpected code shape", () => {
    const error = Object.assign(new Error("boom"), {
      code: "bad code\nwith newline",
    });

    expect(describeDatabaseError(error)).toBe("unrecognized code");
  });

  it("reports a missing code for non-Error values", () => {
    expect(describeDatabaseError(undefined)).toBe("no error code");
    expect(describeDatabaseError({ code: "57P01" })).toBe("no error code");
  });
});
