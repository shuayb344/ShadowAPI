import { isSensitiveKey, REDACTED_VALUE, sanitizeValue } from "./redaction.js";

/**
 * Minimal structured logger.
 *
 * Every record is one JSON line with a fixed prefix:
 *
 * ```
 * {"time":"...","level":"info","service":"shadowapi-api","event":"...","requestId":"..."}
 * ```
 *
 * Fields are copied and redacted before serialization. Error records go to
 * stderr; every other level goes to stdout. The writer, the clock and the level
 * are injectable so tests stay deterministic.
 */

/** Service name written to every record. */
export const LOG_SERVICE_NAME = "shadowapi-api";

/** Supported log levels, from most verbose to least verbose. */
export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

/** Level used when none is configured. */
export const DEFAULT_LOG_LEVEL: LogLevel = "info";

/** Validation message for an unsupported level. It never echoes the value. */
export const INVALID_LOG_LEVEL_MESSAGE =
  "LOG_LEVEL must be one of debug, info, warn, or error";

const LEVEL_RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

/** Record keys the logger owns; a supplied field cannot replace them. */
const RESERVED_FIELD_NAMES = new Set(["time", "level", "service", "event"]);

const EVENT_NAME_PATTERN = /[^A-Za-z0-9_.:-]/g;
const MAX_EVENT_NAME_LENGTH = 96;

export type LogFields = Record<string, unknown>;

export interface LoggerOptions {
  /** Minimum level that is written. Defaults to `info`. */
  level?: LogLevel;
  /** Injectable clock. Defaults to `() => new Date()`. */
  now?: () => Date;
  /** Writer for `debug`, `info`, and `warn`. Defaults to `console.log`. */
  writeStdout?: (line: string) => void;
  /** Writer for `error`. Defaults to `console.error`. */
  writeStderr?: (line: string) => void;
}

export interface Logger {
  readonly level: LogLevel;
  /** True when a record at `level` would be written. */
  isLevelEnabled: (level: LogLevel) => boolean;
  log: (level: LogLevel, event: string, fields?: LogFields) => void;
  debug: (event: string, fields?: LogFields) => void;
  info: (event: string, fields?: LogFields) => void;
  warn: (event: string, fields?: LogFields) => void;
  error: (event: string, fields?: LogFields) => void;
}

/** Returns true when `value` is a supported level. */
export function isLogLevel(value: unknown): value is LogLevel {
  return (
    typeof value === "string" &&
    (LOG_LEVELS as readonly string[]).includes(value)
  );
}

/** Returns the given level, or `info` when none is given. Throws otherwise. */
export function resolveLogLevel(value: LogLevel | undefined): LogLevel {
  if (value === undefined) {
    return DEFAULT_LOG_LEVEL;
  }

  if (!isLogLevel(value)) {
    throw new Error(INVALID_LOG_LEVEL_MESSAGE);
  }

  return value;
}

function normalizeEventName(event: string): string {
  const cleaned = String(event)
    .replace(EVENT_NAME_PATTERN, "")
    .slice(0, MAX_EVENT_NAME_LENGTH);

  return cleaned.length > 0 ? cleaned : "log_event";
}

/**
 * Copies supplied fields into the record: `requestId` first, then the rest in
 * insertion order. Sensitive keys are redacted and unsupported values dropped.
 */
function appendFields(
  record: Record<string, unknown>,
  fields: LogFields | undefined,
): void {
  if (fields === undefined) {
    return;
  }

  const sanitized = sanitizeValue(fields);

  if (
    sanitized === null ||
    typeof sanitized !== "object" ||
    Array.isArray(sanitized)
  ) {
    return;
  }

  const entries = Object.entries(sanitized as Record<string, unknown>);

  for (const [key, value] of entries) {
    if (key === "requestId" && typeof value === "string") {
      record.requestId = value;
    }
  }

  for (const [key, value] of entries) {
    if (key === "requestId" || RESERVED_FIELD_NAMES.has(key)) {
      continue;
    }

    if (isSensitiveKey(key)) {
      record[key] = REDACTED_VALUE;
      continue;
    }

    record[key] = value;
  }
}

/**
 * Creates a logger writing one JSON record per line.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const level = resolveLogLevel(options.level);
  const now = options.now ?? (() => new Date());
  const writeStdout = options.writeStdout ?? ((line: string) => console.log(line));
  const writeStderr =
    options.writeStderr ?? ((line: string) => console.error(line));
  const minimumRank = LEVEL_RANK[level];

  function write(
    recordLevel: LogLevel,
    event: string,
    fields?: LogFields,
  ): void {
    if (LEVEL_RANK[recordLevel] < minimumRank) {
      return;
    }

    const record: Record<string, unknown> = {
      time: now().toISOString(),
      level: recordLevel,
      service: LOG_SERVICE_NAME,
      event: normalizeEventName(event),
    };

    appendFields(record, fields);

    const line = JSON.stringify(record);

    if (recordLevel === "error") {
      writeStderr(line);
      return;
    }

    writeStdout(line);
  }

  return {
    level,
    isLevelEnabled: (candidate: LogLevel) =>
      LEVEL_RANK[candidate] >= minimumRank,
    log: write,
    debug: (event, fields) => write("debug", event, fields),
    info: (event, fields) => write("info", event, fields),
    warn: (event, fields) => write("warn", event, fields),
    error: (event, fields) => write("error", event, fields),
  };
}

let defaultLogger: Logger | undefined;

/**
 * Returns the process-wide logger. Modules use this accessor at call time so a
 * logger configured by the server entry point (with `LOG_LEVEL`) applies to all
 * of them, and so tests can replace it.
 */
export function getDefaultLogger(): Logger {
  defaultLogger ??= createLogger();
  return defaultLogger;
}

/** Replaces the process-wide logger. Tests use it to capture records. */
export function setDefaultLogger(logger: Logger | undefined): void {
  defaultLogger = logger;
}
