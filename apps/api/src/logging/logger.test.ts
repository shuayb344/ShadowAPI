import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_LOG_LEVEL,
  INVALID_LOG_LEVEL_MESSAGE,
  LOG_SERVICE_NAME,
  createLogger,
  getDefaultLogger,
  isLogLevel,
  resolveLogLevel,
  setDefaultLogger,
  type LogLevel,
} from "./logger.js";

const FIXED_TIME = new Date("2026-01-02T03:04:05.678Z");

interface Captured {
  stdout: string[];
  stderr: string[];
}

function createCapturingLogger(level?: LogLevel): {
  logger: ReturnType<typeof createLogger>;
  captured: Captured;
} {
  const captured: Captured = { stdout: [], stderr: [] };
  const logger = createLogger({
    level,
    now: () => FIXED_TIME,
    writeStdout: (line) => captured.stdout.push(line),
    writeStderr: (line) => captured.stderr.push(line),
  });

  return { logger, captured };
}

function parseAll(lines: string[]): Record<string, unknown>[] {
  return lines.map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("resolveLogLevel", () => {
  it("defaults to info when no level is configured", () => {
    expect(DEFAULT_LOG_LEVEL).toBe("info");
    expect(resolveLogLevel(undefined)).toBe("info");
  });

  it.each(["debug", "info", "warn", "error"])("accepts %j", (level) => {
    expect(isLogLevel(level)).toBe(true);
    expect(resolveLogLevel(level as LogLevel)).toBe(level);
  });

  it.each(["verbose", "INFO", " info", "info ", "", "trace", "silent"])(
    "rejects the unsupported level %j",
    (level) => {
      expect(isLogLevel(level)).toBe(false);
      expect(() => resolveLogLevel(level as LogLevel)).toThrow(
        INVALID_LOG_LEVEL_MESSAGE,
      );
    },
  );

  it("never echoes the supplied level value in the validation error", () => {
    let message = "";

    try {
      resolveLogLevel("verbose" as LogLevel);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toBe(INVALID_LOG_LEVEL_MESSAGE);
    expect(message).not.toContain("verbose");
  });
});

describe("createLogger record shape", () => {
  it("writes time, level, service, event, and requestId in a fixed order", () => {
    const { logger, captured } = createCapturingLogger();
    expect(logger.level).toBe("info");

    logger.info("request_completed", {
      requestId: "req-1",
      method: "GET",
      statusCode: 200,
    });

    expect(captured.stdout).toHaveLength(1);
    expect(captured.stderr).toHaveLength(0);

    const line = captured.stdout[0]!;
    const record = JSON.parse(line) as Record<string, unknown>;

    expect(Object.keys(record)).toEqual([
      "time",
      "level",
      "service",
      "event",
      "requestId",
      "method",
      "statusCode",
    ]);
    expect(record).toEqual({
      time: "2026-01-02T03:04:05.678Z",
      level: "info",
      service: LOG_SERVICE_NAME,
      event: "request_completed",
      requestId: "req-1",
      method: "GET",
      statusCode: 200,
    });
  });

  it("writes one JSON record per line", () => {
    const { logger, captured } = createCapturingLogger("debug");

    logger.debug("first");
    logger.info("second");
    logger.warn("third");
    logger.error("fourth");

    const text = [...captured.stdout, ...captured.stderr].join("\n");
    const lines = text.split("\n");

    expect(lines).toHaveLength(4);
    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
    expect(parseAll(lines).map((record) => record.event)).toEqual([
      "first",
      "second",
      "third",
      "fourth",
    ]);
  });

  it("omits requestId when it is not supplied or not a string", () => {
    const { logger, captured } = createCapturingLogger();

    logger.info("no_request_id");
    logger.info("bad_request_id", { requestId: 42 });

    const records = parseAll(captured.stdout);
    expect(records[0]).not.toHaveProperty("requestId");
    expect(records[1]).not.toHaveProperty("requestId");
  });

  it("does not let supplied fields replace the fixed record keys", () => {
    const { logger, captured } = createCapturingLogger();

    logger.info("real_event", {
      time: "1999-01-01T00:00:00.000Z",
      level: "error",
      service: "other-service",
      event: "other_event",
    });

    const record = parseAll(captured.stdout)[0]!;
    expect(record.time).toBe("2026-01-02T03:04:05.678Z");
    expect(record.level).toBe("info");
    expect(record.service).toBe(LOG_SERVICE_NAME);
    expect(record.event).toBe("real_event");
  });
});

describe("createLogger level filtering and destinations", () => {
  it.each([
    ["debug", ["debug_event", "info_event", "warn_event", "error_event"]],
    ["info", ["info_event", "warn_event", "error_event"]],
    ["warn", ["warn_event", "error_event"]],
    ["error", ["error_event"]],
  ] as const)("writes only %s and above", (level, expected) => {
    const { logger, captured } = createCapturingLogger(level);

    logger.debug("debug_event");
    logger.info("info_event");
    logger.warn("warn_event");
    logger.error("error_event");

    const events = [
      ...parseAll(captured.stdout),
      ...parseAll(captured.stderr),
    ].map((record) => record.event);

    expect(events).toEqual(expected);
  });

  it("sends debug, info, and warn to stdout and error to stderr", () => {
    const { logger, captured } = createCapturingLogger("debug");

    logger.debug("d");
    logger.info("i");
    logger.warn("w");
    logger.error("e");

    expect(parseAll(captured.stdout).map((record) => record.level)).toEqual([
      "debug",
      "info",
      "warn",
    ]);
    expect(parseAll(captured.stderr).map((record) => record.level)).toEqual([
      "error",
    ]);
  });

  it("reports whether a level is enabled", () => {
    const { logger } = createCapturingLogger("warn");

    expect(logger.isLevelEnabled("debug")).toBe(false);
    expect(logger.isLevelEnabled("info")).toBe(false);
    expect(logger.isLevelEnabled("warn")).toBe(true);
    expect(logger.isLevelEnabled("error")).toBe(true);
  });

  it("rejects an unsupported level at construction", () => {
    expect(() => createLogger({ level: "verbose" as LogLevel })).toThrow(
      INVALID_LOG_LEVEL_MESSAGE,
    );
  });
});

describe("createLogger field safety", () => {
  it("redacts sensitive keys, nested objects, and arrays without mutating the input", () => {
    const { logger, captured } = createCapturingLogger();
    const fields = {
      authorization: "Bearer abc123",
      nested: {
        password: "hunter2",
        safe: "kept",
      },
      items: [{ token: "t-1" }, { safe: 2 }],
      databaseUrl: "postgresql://user:pass@127.0.0.1:5432/db",
    };
    const snapshot = structuredClone(fields);

    logger.info("redaction_probe", fields);

    const record = parseAll(captured.stdout)[0]!;
    expect(record.authorization).toBe("[REDACTED]");
    expect(record.databaseUrl).toBe("[REDACTED]");
    expect(record.nested).toEqual({ password: "[REDACTED]", safe: "kept" });
    expect(record.items).toEqual([{ token: "[REDACTED]" }, { safe: 2 }]);
    expect(fields).toEqual(snapshot);
  });

  it("redacts credential shapes inside free-text fields", () => {
    const { logger, captured } = createCapturingLogger();

    logger.error("request_failed", {
      message:
        "connect failed for postgresql://shadowapi:secret@10.0.0.5:5432/db with Bearer abc.def.ghi and sh_live_keyvalue123",
    });

    const line = captured.stderr[0]!;
    expect(line).not.toContain("shadowapi:secret");
    expect(line).not.toContain("10.0.0.5");
    expect(line).not.toContain("abc.def.ghi");
    expect(line).not.toContain("keyvalue123");
    expect(line).toContain("[REDACTED]");
  });

  it("reduces an Error instance to its name and redacted message", () => {
    const { logger, captured } = createCapturingLogger();
    const error = Object.assign(
      new Error("failed for postgresql://user:pass@127.0.0.1/db"),
      { code: "ECONNREFUSED" },
    );

    logger.error("error_field_probe", { error });

    const record = parseAll(captured.stderr)[0]!;
    expect(record.error).toEqual({ name: "Error", message: "failed for postgresql://[REDACTED]" });
    expect(JSON.stringify(record)).not.toContain("127.0.0.1");
  });

  it("drops class instances such as request and response objects", () => {
    const { logger, captured } = createCapturingLogger();

    class FakeRequest {
      url = "/secret?token=abc";
      headers: Record<string, string> = { authorization: "Bearer x" };
    }

    logger.info("class_instance_probe", {
      request: new FakeRequest(),
      kept: "value",
    });

    const line = captured.stdout[0]!;
    const record = JSON.parse(line) as Record<string, unknown>;
    expect(record).not.toHaveProperty("request");
    expect(record.kept).toBe("value");
    expect(line).not.toContain("/secret");
  });

  it("handles null, arrays, and unsupported primitive values", () => {
    const { logger, captured } = createCapturingLogger();
    const throwing = () => {
      throw new Error("should never run");
    };

    logger.info("primitive_probe", {
      nullValue: null,
      list: [1, "two", null],
      callback: throwing,
      symbol: Symbol("x"),
      big: 10n,
    });

    const record = parseAll(captured.stdout)[0]!;
    expect(record.nullValue).toBeNull();
    expect(record.list).toEqual([1, "two", null]);
    expect(record.big).toBe("10");
    expect(record).not.toHaveProperty("callback");
    expect(record).not.toHaveProperty("symbol");
  });

  it("sanitizes an unsafe event name", () => {
    const { logger, captured } = createCapturingLogger();

    logger.info("bad event\nname\u0000with control");

    const record = parseAll(captured.stdout)[0]!;
    expect(record.event).toBe("badeventnamewithcontrol");
    expect(captured.stdout[0]).not.toContain("\n");
  });
});

describe("default logger", () => {
  it("returns the same instance until it is replaced", () => {
    const original = getDefaultLogger();
    expect(getDefaultLogger()).toBe(original);

    const replacement = createLogger({ writeStdout: () => {}, writeStderr: () => {} });
    setDefaultLogger(replacement);
    expect(getDefaultLogger()).toBe(replacement);

    setDefaultLogger(original);
    expect(getDefaultLogger()).toBe(original);
  });

  it("writes to stdout and stderr by default", () => {
    const stdout = vi.spyOn(console, "log").mockImplementation(() => {});
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});

    const logger = createLogger({ level: "debug" });
    logger.info("console_probe", { requestId: "req-1" });
    logger.error("console_error_probe");

    expect(stdout).toHaveBeenCalledTimes(1);
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stdout.mock.calls[0]![0] as string)).toMatchObject({
      event: "console_probe",
      requestId: "req-1",
    });
    expect(JSON.parse(stderr.mock.calls[0]![0] as string)).toMatchObject({
      event: "console_error_probe",
      level: "error",
    });

    stdout.mockRestore();
    stderr.mockRestore();
  });
});
