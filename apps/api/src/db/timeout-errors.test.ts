import { describe, expect, it } from "vitest";

import {
  describeDatabaseError,
  isDatabaseUnavailableError,
  isStatementTimeoutError,
} from "./errors.js";

function postgresError(fields: Record<string, unknown>): Error {
  return Object.assign(new Error("database error"), fields);
}

describe("pool acquisition timeout", () => {
  it("classifies the pg-pool connect timeout message as unavailable", () => {
    const error = postgresError({ message: "timeout exceeded when trying to connect" });

    expect(isDatabaseUnavailableError(error)).toBe(true);
    expect(isStatementTimeoutError(error)).toBe(false);
  });

  it("does not classify an unrelated message as unavailable", () => {
    expect(isDatabaseUnavailableError(new Error("timeout"))).toBe(false);
  });
});

describe("statement timeout", () => {
  it("classifies SQLSTATE 57014 with a server shape as a timeout", () => {
    const error = postgresError({ code: "57014", severity: "ERROR" });

    expect(isStatementTimeoutError(error)).toBe(true);
    expect(isDatabaseUnavailableError(error)).toBe(false);
    expect(describeDatabaseError(error)).toBe("code 57014");
  });

  it("classifies a wrapped Drizzle cause", () => {
    const cause = postgresError({ code: "57014", severity: "ERROR" });
    const error = postgresError({ message: "Failed query", cause });

    expect(isStatementTimeoutError(error)).toBe(true);
  });

  it("rejects 57014 without a PostgreSQL server shape", () => {
    const error = postgresError({ code: "57014" });

    expect(isStatementTimeoutError(error)).toBe(false);
  });

  it("does not classify lock and deadlock errors as timeouts", () => {
    expect(
      isStatementTimeoutError(postgresError({ code: "55P03", severity: "ERROR" })),
    ).toBe(false);
    expect(
      isStatementTimeoutError(postgresError({ code: "40P01", severity: "ERROR" })),
    ).toBe(false);
    expect(
      isDatabaseUnavailableError(postgresError({ code: "55P03", severity: "ERROR" })),
    ).toBe(false);
  });

  it("does not classify constraint violations, syntax errors or plain errors", () => {
    for (const code of ["23505", "23503", "42601", "42P01"]) {
      const error = postgresError({ code, severity: "ERROR" });
      expect(isStatementTimeoutError(error)).toBe(false);
      expect(isDatabaseUnavailableError(error)).toBe(false);
    }

    expect(isStatementTimeoutError(new Error("plain failure"))).toBe(false);
    expect(isStatementTimeoutError(null)).toBe(false);
    expect(isStatementTimeoutError("57014")).toBe(false);
  });
});
